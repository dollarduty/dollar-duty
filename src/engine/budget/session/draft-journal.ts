// The phone's journal with a draft over it: while one is open, what the budget writes is held in memory and read back
// from there, and reaches the journal all together when the draft is kept, or not at all. It lets many changes be made
// as one: one that can't be made takes the rest back, and none is ever half kept.
import type { Journal } from './types';

export interface DraftJournal {
  journal: Journal;
  begin(): void;
  /** Writes what the draft holds to the journal, and closes it. */
  keep(): void;
  discard(): void;
}

export function draftJournal(under: Journal): DraftJournal {
  /** What the open draft holds, null for a key removed; null when no draft is open. */
  let held: Map<string, string | null> | null = null;
  const put = (key: string, value: string | null) =>
    value === null ? under.removeItem(key) : under.setItem(key, value);
  return {
    journal: {
      getItem: (key) => (held?.has(key) ? (held.get(key) ?? null) : under.getItem(key)),
      setItem: (key, value) => void (held ? held.set(key, value) : under.setItem(key, value)),
      removeItem: (key) => void (held ? held.set(key, null) : under.removeItem(key)),
      onOtherTab: (changed) => under.onOtherTab(changed),
    },
    begin() {
      if (held) throw new Error('A draft of changes is already open.');
      held = new Map();
    },
    keep() {
      const all = held ?? new Map<string, string | null>();
      held = null;
      for (const [key, value] of all) put(key, value);
    },
    discard() {
      held = null;
    },
  };
}
