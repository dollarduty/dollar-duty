// One device's copy of the budget: taking in other devices' diffs, making its own changes, and publishing them.
import { listHolding, splitOffChildLists, type FoundList } from './children';
import type { SyncDiff } from './formats';
import { gatherDiffs, highestDataVersion, type Arrival } from './gather';
import { decideMeeting, overlay, replaceContents, type ConflictRule } from './merge';
import { childlessKey, compareDataVersions, CURRENT_DATA_VERSION, stampOf, type Entity } from './model';
import { Undo } from './undo';
import { formatStamp, get, join, type VV } from './vv';

export { planImport, type PlanInput } from './gather';

/** A diff written by a newer version than this one reads. */
export class FormatVersionTooHighError extends Error {
  override name = 'FormatVersionTooHighError';
}

export interface ImportReport {
  /** How many diffs. */
  imported: number;
  created: string[];
  /** Those where the incoming version was newer; conflicts are listed apart. */
  overwritten: string[];
  /** The stamps are those before settling; `kept` when the local one won. */
  conflicts: { entityId: string; local: string; incoming: string; kept: boolean; rule: ConflictRule }[];
  /** A parent's id for each child list found inside it and taken in. */
  aggregateArrays: string[];
}

export interface ReplicaOptions {
  device: string;
  maxDataVersion?: string;
  childless?: ReadonlyMap<string, boolean>;
}

export type Editing = Pick<
  Replica,
  'device' | 'entities' | 'write' | 'delete' | 'uploadArrived' | 'ownCounter' | 'checkpoint' | 'rollback' | 'commit'
>;

/** Lists that travel inside their transaction, in the order their entries are numbered. */
const INNER_LISTS = ['subTransactions', 'matchedTransactions'];

export class Replica {
  readonly device: string;
  entities = new Map<string, Entity>();
  knowledge: Map<string, number>;
  lastPublished: Map<string, number> | null = null;
  readonly changed = new Map<string, Entity>();
  readonly maxDataVersion: string;
  highestDataVersionImported: string | null = null;
  stampedByImport = 0;
  readonly childless: Map<string, boolean>;
  /** The run of changes under way, if any. */
  private run: Undo | null = null;
  /** The import under way, so that one failing halfway leaves nothing behind. */
  private importing: Undo | null = null;

  constructor(opts: ReplicaOptions, entities?: Map<string, Entity>, knowledge?: VV) {
    this.device = opts.device;
    this.maxDataVersion = opts.maxDataVersion ?? CURRENT_DATA_VERSION;
    this.childless = new Map(opts.childless);
    this.knowledge = new Map(knowledge);
    if (entities) for (const [id, entity] of entities) this.entities.set(id, { ...entity });
  }

  clone(): Replica {
    const copy = new Replica(this, this.entities, this.knowledge);
    for (const entity of copy.entities.values()) unshareInnerLists(entity);
    for (const id of this.changed.keys()) {
      const entity = copy.entities.get(id);
      if (entity) copy.changed.set(id, entity);
    }
    copy.lastPublished = this.lastPublished && new Map(this.lastPublished);
    copy.highestDataVersionImported = this.highestDataVersionImported;
    copy.stampedByImport = this.stampedByImport;
    return copy;
  }

  // ---- Taking in diffs

  importDiffs(diffs: SyncDiff[]): ImportReport {
    const dataVersion = highestDataVersion(diffs.map((diff) => diff.dataVersion));
    if (compareDataVersions(dataVersion, this.maxDataVersion) > 0) {
      throw new FormatVersionTooHighError(
        `These changes use data version ${dataVersion}, newer than the ${this.maxDataVersion} this app reads`,
      );
    }
    const { versions, end } = gatherDiffs(diffs);
    const report: ImportReport = {
      imported: diffs.length,
      created: [],
      overwritten: [],
      conflicts: [],
      aggregateArrays: [],
    };
    const hadOwnChanges = this.hasOwnChanges();
    this.importing = new Undo(this);
    try {
      const needStamp: string[] = [];
      for (const [entityId, arrivals] of versions) {
        if (this.settleEntity(entityId, arrivals, end, report)) needStamp.push(entityId);
      }
      this.knowledge = join(this.knowledge, end);
      this.lastPublished ??= new Map(this.knowledge);
      // Only now, so that the new numbers come after every number the diffs brought.
      this.stampSettled(needStamp);
      this.highestDataVersionImported = highestDataVersion([this.highestDataVersionImported, dataVersion]);
      if (!hadOwnChanges && ![...this.changed.values()].some((e) => this.isUnpublished(e))) this.changed.clear();
    } catch (error) {
      this.importing.restore();
      throw error;
    } finally {
      this.importing = null;
    }
    return report;
  }

  /** Takes in one entity's versions, one by one. True when a conflict was settled that needs a new stamp. */
  private settleEntity(entityId: string, arrivals: Arrival[], end: VV, report: ImportReport): boolean {
    this.remember(entityId);
    let needsStamp = false;
    for (const incoming of arrivals) {
      const local = this.entities.get(entityId);
      if (!local) {
        this.entities.set(entityId, incoming.entity);
        this.replaceChildren(entityId, incoming.lists, report);
        report.created.push(entityId);
        continue;
      }
      const meeting = decideMeeting(local, this.knowledge, incoming.entity, end);
      if (meeting.kind === 'local-newer') continue;
      if (meeting.kind === 'incoming-newer') {
        report.overwritten.push(entityId);
        this.takeOver(local, incoming, report);
        continue;
      }
      const { localWins, rule } = meeting;
      report.conflicts.push({
        entityId,
        local: String(local.entityVersion),
        incoming: String(incoming.entity.entityVersion),
        kept: localWins,
        rule,
      });
      if (!localWins) this.takeOver(local, incoming, report);
      if (rule !== 'both-resolved') needsStamp = true;
    }
    // The budget's own knowledge speaks for it from now on.
    const settled = this.entities.get(entityId);
    if (settled) settled.madeWithKnowledge = null;
    return needsStamp;
  }

  private takeOver(local: Entity, incoming: Arrival, report: ImportReport): void {
    this.changingParent(local, () => overlay(local, incoming.entity));
    this.replaceChildren(local.entityId, incoming.lists, report);
  }

  private replaceChildren(parentId: string, lists: FoundList[], report: ImportReport): void {
    for (const { spec, children } of lists) {
      report.aggregateArrays.push(parentId);
      const given = new Set(children.map((child) => child.entityId));
      for (const [id, entity] of this.entities) {
        if (entity.entityType !== spec.childType || entity[spec.parentKey] !== parentId || given.has(id)) continue;
        this.remember(id);
        this.entities.delete(id);
        this.changed.delete(id);
      }
      for (const child of children) {
        // Being in the list says whose child it is and of what kind, should the child itself not.
        this.putAsGiven({
          entityType: spec.childType,
          [spec.parentKey]: parentId,
          ...(child as Partial<Entity>),
        } as Entity);
      }
      if (children.length === 0) this.childless.set(childlessKey(parentId, spec.property), true);
    }
  }

  private putAsGiven(entity: Entity): void {
    this.remember(entity.entityId);
    // Whatever this device had changed in it is gone, so there is nothing of it to publish.
    this.changed.delete(entity.entityId);
    const existing = this.entities.get(entity.entityId);
    if (existing) this.changingParent(existing, () => replaceContents(existing, entity));
    else this.entities.set(entity.entityId, entity);
  }

  private stampSettled(entityIds: string[]): void {
    for (const id of entityIds) {
      // A child settled first can have been dropped since, by a list found inside its parent.
      const entity = this.entities.get(id);
      if (!entity) continue;
      this.stampOwn(entity, true);
      this.stampedByImport++;
    }
  }

  // ---- This device's own changes

  checkpoint(): void {
    this.run = new Undo(this);
  }

  rollback(): void {
    if (!this.run) return;
    this.run.restore();
    this.run = null;
    this.knowledge.set(this.device, this.ownCounter());
  }

  commit(): void {
    this.run = null;
  }

  write(entityId: string, patch: Partial<Entity> & { entityType?: string }): Entity {
    const existing = this.entities.get(entityId);
    const entityType = existing?.entityType ?? patch.entityType;
    if (!entityType) throw new Error(`Making entity ${entityId} needs an entityType`);
    this.remember(entityId);
    this.stampInnerEntries(patch);
    const target: Entity = existing ?? { entityId, entityType };
    if (!existing) this.entities.set(entityId, target);
    this.changingParent(target, () => overlay(target, patch));
    this.stampOwn(target, false);
    return target;
  }

  delete(entityId: string): Entity {
    return this.write(entityId, { isTombstone: true });
  }

  ownCounter(): number {
    return get(this.knowledge, this.device);
  }

  /** Numbers spent settling conflicts are in no file, so they say nothing about an upload having arrived. */
  uploadArrived(flight: { device: string; counter: number }): boolean {
    return get(this.knowledge, flight.device) - this.stampedByImport >= flight.counter;
  }

  private nextStamp(): string {
    const counter = this.ownCounter() + 1;
    this.knowledge.set(this.device, counter);
    return formatStamp({ device: this.device, counter });
  }

  private stampOwn(entity: Entity, isResolvedConflict: boolean): void {
    entity.madeWithKnowledge = null;
    entity.isResolvedConflict = isResolvedConflict;
    entity.entityVersion = this.nextStamp();
    this.changed.set(entity.entityId, entity);
  }

  private stampInnerEntries(patch: Partial<Entity>): void {
    for (const property of INNER_LISTS) {
      const entries = patch[property];
      if (!Array.isArray(entries)) continue;
      for (const entry of entries as Entity[]) {
        if (entry.entityVersion) continue;
        this.run?.rememberEntry(entry);
        entry.isResolvedConflict = false;
        entry.entityVersion = this.nextStamp();
      }
    }
  }

  // ---- Publishing

  takeDiffToPublish(deviceGUID: string): SyncDiff | null {
    if (!this.lastPublished) throw new Error('Nothing can be published before the first import');
    if (!this.hasOwnChanges()) return null;
    const diff: SyncDiff = {
      dataVersion: CURRENT_DATA_VERSION,
      shortDeviceId: this.device,
      deviceGUID,
      startVersion: new Map(this.knowledge).set(this.device, get(this.lastPublished, this.device)),
      endVersion: new Map(this.knowledge),
      items: [...this.changed.values()].filter((e) => this.isUnpublished(e)).map(asPublished),
      extra: {},
    };
    this.changed.clear();
    this.lastPublished = new Map(this.knowledge);
    return diff;
  }

  /** Whether this device's number has moved since it last published. */
  private hasOwnChanges(): boolean {
    if (!this.lastPublished) return this.changed.size > 0;
    return this.ownCounter() !== get(this.lastPublished, this.device);
  }

  /** Whether the entity's present version is this device's own, and in no file yet. */
  private isUnpublished(entity: Entity): boolean {
    const { device, counter } = stampOf(entity);
    return device === this.device && counter > get(this.lastPublished ?? new Map(), this.device);
  }

  // ---- Shared by all changes

  private remember(entityId: string): void {
    this.run?.remember(entityId);
    this.importing?.remember(entityId);
  }

  /** Makes a change to an entity; if that takes it out of a parent's list, the list is known to have held something. */
  private changingParent(entity: Entity, change: () => void): void {
    const before = listHolding(entity);
    change();
    if (before && listHolding(entity) !== before) this.childless.set(before, true);
  }
}

function asPublished(entity: Entity): Entity {
  return {
    ...splitOffChildLists(entity).entity,
    madeWithKnowledge: null,
    isResolvedConflict: !!entity.isResolvedConflict,
    isTombstone: !!entity.isTombstone,
  };
}

/** Entries get their numbers in place, so two replicas can't hold the same ones. */
function unshareInnerLists(entity: Entity): void {
  for (const property of INNER_LISTS) {
    const entries = entity[property];
    if (Array.isArray(entries)) entity[property] = entries.map((entry) => ({ ...entry }));
  }
}
