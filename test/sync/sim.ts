// A simulated Dropbox with several devices running the sync core, used by the property and
// fault-injection tests. Each device sees its own, possibly stale and partial, view of the
// shared folder: files arrive late, in any order, half-written, or more than once.

import { checkDiffEnvelope, ProtocolViolation } from '../../harness/validator';
import type { Entity, Knowledge, SyncIO } from '../../src/engine/sync';
import { openDevice } from '../../src/engine/sync/device';

type OpenDevice = ReturnType<typeof openDevice>;

export type Fault = 'none' | 'truncate' | 'duplicate';

/** When every simulated diff says it was published; the sim has no clock. */
const PUBLISHED_AT = Date.parse('2026-10-16T09:00:00Z');

interface Published {
  name: string;
  content: string;
}

export interface DeviceView {
  device: OpenDevice;
  /** What this device's Dropbox has so far: file name → content as currently visible. */
  visible: Map<string, string>;
  /** Its own counter as of its last publish. */
  published: number;
}

export interface Ghost {
  kind: 'edit' | 'delete';
  device: string;
  entityId: string;
  field?: string;
  value?: number;
  counter: number;
  knowledge: Knowledge;
}

export class Sim {
  readonly devices = new Map<string, DeviceView>();
  readonly published: Published[] = [];
  readonly ghosts: Ghost[] = [];

  constructor(ids: string[], entities: string[]) {
    // Every device starts from the same snapshot, like opening one Budget.yfull.
    const base = entities.map(
      (id): Entity => ({ entityId: id, entityType: 'transaction', entityVersion: 'A-0', f1: 0, f2: 0 }),
    );
    for (const d of ids)
      this.devices.set(d, { device: openDevice(d, { entities: base }), visible: new Map(), published: 0 });
  }

  entity(device: string, entityId: string): Entity | undefined {
    return this.devices.get(device)!.device.entities.get(entityId);
  }

  knowledge(device: string): Knowledge {
    return this.devices.get(device)!.device.knowledge;
  }

  edit(device: string, entityId: string, field: 'f1' | 'f2', value: number) {
    const d = this.devices.get(device)!.device;
    if (d.entities.get(entityId)?.isTombstone) return;
    d.write(entityId, { [field]: value });
    this.ghosts.push({
      kind: 'edit',
      device,
      entityId,
      field,
      value,
      counter: d.knowledge.get(device),
      knowledge: d.knowledge,
    });
  }

  delete(device: string, entityId: string) {
    const d = this.devices.get(device)!.device;
    if (d.entities.get(entityId)?.isTombstone) return;
    d.delete(entityId);
    this.ghosts.push({ kind: 'delete', device, entityId, counter: d.knowledge.get(device), knowledge: d.knowledge });
  }

  publish(device: string) {
    const view = this.devices.get(device)!;
    const file = view.device.publish(`GUID-${device}`, PUBLISHED_AT);
    if (!file) return;
    const bad = checkDiffEnvelope(file.name, file.content, { shortDeviceId: device, deviceGUID: `GUID-${device}` }); // the protocol rules, on every diff any history produces
    if (bad.length) throw new ProtocolViolation(bad);
    this.published.push(file);
    view.visible.set(file.name, file.content); // a device sees its own file at once
    view.published = view.device.knowledge.get(device);
  }

  /** Dropbox brings one published file to a device, possibly with a fault. */
  deliver(device: string, index: number, fault: Fault) {
    if (!this.published.length) return;
    const p = this.published[index % this.published.length];
    const view = this.devices.get(device)!;
    if (fault === 'truncate' && view.visible.get(p.name) !== p.content) {
      view.visible.set(p.name, p.content.slice(0, Math.max(1, Math.floor(p.content.length / 2))));
    } else {
      view.visible.set(p.name, p.content);
      if (fault === 'duplicate')
        view.visible.set(p.name.replace('.ydiff', " (iPhone's conflicted copy 2026-10-16).ydiff"), p.content);
    }
  }

  /** One sync pass on a device: it takes in what it can of the files it sees; one it can't read yet waits. */
  async sync(device: string) {
    const view = this.devices.get(device)!;
    await view.device.receive([...view.visible].map(([name, content]) => ({ name, content })));
  }

  /** Deliver everything intact everywhere and sync until nothing changes. */
  async quiesce() {
    for (let round = 0; round < 50; round++) {
      const before = this.fingerprint();
      for (const d of this.devices.keys()) this.publish(d);
      for (const d of this.devices.keys()) {
        for (let i = 0; i < this.published.length; i++) this.deliver(d, i, 'none');
        await this.sync(d);
      }
      if (this.fingerprint() === before) return;
    }
    throw new Error('Did not quiesce in 50 rounds');
  }

  fingerprint(): string {
    return [...this.devices.keys()]
      .map((d) => `${d}:${this.knowledge(d)}:${this.published.length}:${this.state(d)}`)
      .join('|');
  }

  /** Replicated values only (what a user sees), per device. */
  state(device: string): string {
    return JSON.stringify(
      [...this.devices.get(device)!.device.entities.values()]
        .sort((a, b) => (a.entityId < b.entityId ? -1 : 1))
        .map((e) => [e.entityId, Boolean(e.isTombstone), e.f1 ?? 0, e.f2 ?? 0]),
    );
  }
}

/**
 * A SyncIO whose next write to a matching path fails, for testing a sync that is cut off part-way.
 * 'before': the write never reaches the folder. 'after': it did, but the answer was lost, which
 * is what a dropped mobile connection looks like to the app.
 */
export class FlakyIO implements SyncIO {
  private cut: { match: (path: string) => boolean; when: 'before' | 'after' } | null = null;
  constructor(readonly inner: SyncIO) {}

  /** The next write or create whose path matches fails once. */
  cutNext(match: (path: string) => boolean, when: 'before' | 'after') {
    this.cut = { match, when };
  }

  list = (path: string) => this.inner.list(path);
  read = (path: string) => this.inner.read(path);
  write = (path: string, content: string) => this.attempt(path, () => this.inner.write(path, content));
  create = (path: string, content: string) => this.attempt(path, () => this.inner.create(path, content));

  private async attempt(path: string, op: () => Promise<void>) {
    const cut = this.cut?.match(path) ? this.cut : null;
    if (!cut) return op();
    this.cut = null;
    if (cut.when === 'after') await op();
    throw new Error('network lost');
  }
}
