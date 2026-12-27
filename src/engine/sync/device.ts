// A device that stays open between syncs, for tests: the actor of spec/YnabSync.tla, and YNAB 4 desktop left
// running. `exchange` reads the folder, edits and publishes in one call, which is what keeps the phone safe; a
// trace TLC found can need a device that edits before it has seen a diff and publishes only after taking it in.
// This does each as a step of its own, under desktop's rules, in any order a test asks for.
import { diffFileName, parseDiffFileName, serializeDiff } from './formats';
import { importAvailable } from './load';
import type { Entity } from './model';
import { type PlanInput, Replica } from './replica';
import { compareForSort, Knowledge } from './vv';

export interface OpenDevice {
  /** Changes an entity on this device, or creates it (`fields` then needs an entityType). */
  write(entityId: string, fields: Partial<Entity>): void;
  delete(entityId: string): void;
  /** The diff file desktop would write for what changed since the last publish, published at `at`: its name and content. Null when nothing did. */
  publish(deviceGUID: string, at: number): { name: string; content: string } | null;
  /**
   * Takes in what it can of these diff files, as desktop would find them in the folder; one it can't read waits.
   * Says which files it skipped as already known.
   */
  receive(files: { name: string; content: string }[]): Promise<{ alreadyKnown: string[] }>;
  readonly entities: ReadonlyMap<string, Entity>;
  readonly knowledge: Knowledge;
}

export function openDevice(
  letter: string,
  start: { entities: ReadonlyMap<string, Entity> | Entity[]; knowledge?: Knowledge | null },
): OpenDevice {
  const entities = Array.isArray(start.entities) ? new Map(start.entities.map((e) => [e.entityId, e])) : start.entities;
  const replica = new Replica({ device: letter }, new Map(entities), start.knowledge?.counters ?? new Map());
  replica.importDiffs([]);
  return {
    write: (entityId, fields) => void replica.write(entityId, fields),
    delete: (entityId) => void replica.delete(entityId),
    publish(deviceGUID, at) {
      const diff = replica.takeDiffToPublish(deviceGUID);
      return (
        diff && { name: diffFileName(diff.startVersion, diff.endVersion, letter), content: serializeDiff(diff, at) }
      );
    },
    async receive(files) {
      // Desktop reads one device's folder at a time, each sorted by version.
      const candidates = files
        .flatMap((f) => {
          const name = parseDiffFileName(f.name);
          return name ? [{ name, ref: f }] : [];
        })
        .sort(
          (a, b) =>
            (a.name.device < b.name.device ? -1 : a.name.device > b.name.device ? 1 : 0) ||
            compareForSort(a.name.start, b.name.start) ||
            compareForSort(a.name.end, b.name.end),
        );
      const done = await importAvailable(
        replica,
        candidates as PlanInput<(typeof files)[number]>[],
        (f) => f.content,
        (f) => f.name,
        'resilient',
      );
      return { alreadyKnown: done.alreadyKnown };
    },
    get entities() {
      return replica.entities;
    },
    get knowledge() {
      return Knowledge.of(replica.knowledge);
    },
  };
}
