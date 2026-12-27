// Taking back changes to a replica. Only what is touched is remembered, as copying a whole budget per edit would be slow.
import { replaceContents } from './merge';
import type { Entity } from './model';

/** The parts of a replica that change. */
export interface ReplicaState {
  entities: Map<string, Entity>;
  knowledge: Map<string, number>;
  lastPublished: Map<string, number> | null;
  readonly changed: Map<string, Entity>;
  highestDataVersionImported: string | null;
  stampedByImport: number;
  readonly childless: Map<string, boolean>;
}

export class Undo {
  /** By id, each touched entity as it was; null for one that didn't exist. */
  private readonly touched = new Map<string, { entity: Entity; contents: Entity } | null>();
  private readonly entries: { entry: Entity; contents: Entity }[] = [];
  private readonly knowledge: Map<string, number>;
  private readonly lastPublished: Map<string, number> | null;
  private readonly changed: Map<string, Entity>;
  private readonly childless: Map<string, boolean>;
  private readonly highestDataVersionImported: string | null;
  private readonly stampedByImport: number;

  constructor(private readonly state: ReplicaState) {
    this.knowledge = new Map(state.knowledge);
    this.lastPublished = state.lastPublished && new Map(state.lastPublished);
    this.changed = new Map(state.changed);
    this.childless = new Map(state.childless);
    this.highestDataVersionImported = state.highestDataVersionImported;
    this.stampedByImport = state.stampedByImport;
  }

  /** To be called before an entity is changed, made or dropped. */
  remember(entityId: string): void {
    if (this.touched.has(entityId)) return;
    const entity = this.state.entities.get(entityId);
    this.touched.set(entityId, entity ? { entity, contents: { ...entity } } : null);
  }

  /** To be called before a split line or match half gets a number: it sits inside its transaction, or with the caller. */
  rememberEntry(entry: Entity): void {
    this.entries.push({ entry, contents: { ...entry } });
  }

  restore(): void {
    const { state } = this;
    for (const [entityId, was] of this.touched) {
      if (was) {
        replaceContents(was.entity, was.contents);
        state.entities.set(entityId, was.entity);
      } else {
        state.entities.delete(entityId);
      }
    }
    for (const { entry, contents } of this.entries) replaceContents(entry, contents);
    refill(state.changed, this.changed);
    refill(state.childless, this.childless);
    state.knowledge = new Map(this.knowledge);
    state.lastPublished = this.lastPublished;
    state.highestDataVersionImported = this.highestDataVersionImported;
    state.stampedByImport = this.stampedByImport;
  }
}

function refill<V>(target: Map<string, V>, from: Map<string, V>): void {
  target.clear();
  for (const [key, value] of from) target.set(key, value);
}
