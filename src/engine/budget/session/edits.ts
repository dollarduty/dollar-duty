// The person's changes to a budget on this phone: recorded in its log and shown at once, undone or redone, or held together
// in a draft. Each schedules the sync that sends it up.
import type { Rules } from '../../core/math';
import type { Entity } from '../../sync';
import { type Change, type Ids, linePayeesAfter, type Log, movedAhead, record, toggle } from '../changes';
import type { Desk } from './desk';
import type { PhoneRecord } from './journal';
import { linePayeesIn, withWaiting } from '../view';
import { livePayeeModes } from '../model';
import type { createSyncTimer } from './sync-timer';
import type { Saved } from './types';

export type Edits = ReturnType<typeof createEdits>;

export function createEdits(desk: Desk, syncTimer: ReturnType<typeof createSyncTimer>) {
  const { env, drafts, storage, synced, emit, read, save } = desk;
  const ids: Ids = { entityId: env.newId, actId: env.newId, now: env.clock };
  /** Settles when the open draft closes; null when none is open. No sync starts while one is: it would send half of it. */
  let drafting: Promise<void> | null = null;

  /** Schedules the sync of a change just saved. A draft's changes are not saved yet: keeping the draft schedules it. */
  const syncSoon = (at: string) => {
    if (!drafting) syncTimer.schedule(at);
  };

  /** `rec` with its new `log`, and with the payees of split lines as the act just done, undone or redone leaves them. */
  function lined(rec: PhoneRecord, log: Log, entry: string, loaded: ReadonlyMap<string, Entity>): PhoneRecord {
    const chosen = linePayeesAfter(log, entry, loaded, linePayeesIn(loaded, rec.log, rec.lines));
    if (!Object.keys(chosen).length) return { ...rec, log };
    const lines = withWaiting(rec.lines, chosen, new Date(env.clock()).toISOString());
    return { ...rec, log, lines, linesWaiting: { ...rec.linesWaiting, ...chosen } };
  }

  /** Records a change to `at`, once it is loaded, and schedules its sync. Returns saved, or why the phone refused. */
  function change(at: string, c: Change): Saved {
    const loaded = synced.entities(at);
    // Nothing to save is not a refusal: the person is told nothing and the sheet closes as on a save.
    if (!at || !loaded) return { saved: true };
    const rec = read(at);
    const out = record(
      rec.log,
      cashCleared(c, rec.rules, loaded),
      loaded,
      ids,
      livePayeeModes(rec.payees),
      rec.formats,
      linePayeesIn(loaded, rec.log, rec.lines),
    );
    if (!out.done) return { saved: true };
    if (out.log !== rec.log) {
      const result = save(at, {
        ...lined(rec, out.log, out.entry, loaded),
        lastAccountId: out.accountId ?? rec.lastAccountId,
      });
      if (!result.saved) return result;
      syncSoon(at);
    }
    const ahead = movedAhead(c, out.log.acts.find((a) => a.id === out.entry)?.facts ?? [], desk.today(), loaded);
    emit(at, [{ kind: 'recorded', done: out.done, entry: out.entry, ...(ahead && { ahead }) }]);
    return { saved: true };
  }

  /** A sync already running ends first, as it writes the same record. */
  async function draft<T>(at: string, work: () => Promise<T>, keep: boolean): Promise<T> {
    if (drafting) throw new Error('A draft of changes is already open.');
    while (syncTimer.isRunning(at)) await syncTimer.now(at);
    let closed: () => void = () => undefined;
    drafting = new Promise((resolve) => {
      closed = resolve;
    });
    drafts.begin();
    try {
      const made = await work();
      if (keep) drafts.keep();
      return made;
    } finally {
      // Kept already, this does nothing.
      drafts.discard();
      drafting = null;
      closed();
      if (storage.waitingOf(at) > 0) syncTimer.schedule(at);
      emit(at);
    }
  }

  function undoOrRedo(at: string, entry: string) {
    const loaded = synced.entities(at);
    if (!at || !loaded) return;
    const rec = read(at);
    const out = toggle(rec.log, entry, loaded, ids);
    if (!out) return;
    if (!save(at, out.refused ? { ...rec, log: out.log } : lined(rec, out.log, entry, loaded)).saved) return;
    if (out.refused) return emit(at, [{ kind: 'refused', verb: out.undone ? 'redo' : 'undo' }]);
    syncSoon(at);
    emit(at, [out.undone ? { kind: 'undone', entry } : { kind: 'redone', entry }]);
  }

  return {
    change,
    draft,
    undoOrRedo,
    syncSoon,
    /** Settles when the open draft closes; null when none is open. */
    drafting: () => drafting,
  };
}

/**
 * New YNAB clears what goes into a cash account as it is added (a wallet has no bank to clear it); YNAB 4 desktop leaves
 * it as the form had it. Only a new transaction: an edit keeps what the person set.
 */
function cashCleared(c: Change, rules: Rules | undefined, entities: ReadonlyMap<string, Entity>): Change {
  if (rules !== 'nynab' || !('add' in c) || c.add.cleared || c.add.reconciled) return c;
  return entities.get(c.add.accountId)?.accountType === 'Cash' ? { add: { ...c.add, cleared: true } } : c;
}
