// What waits to upload is counted from each budget's record, and the screens ask on every redraw. Audit P1-2
// (2026-11-29): re-parsing a real budget's whole record each time cost ~200ms an edit. An unchanged record is parsed
// once; a changed one is counted again, so the count is never stale.
import { expect, it } from 'vitest';
import { createPhoneStorage } from '../../src/engine/budget/session/phone-storage';
import type { Env } from '../../src/engine/budget/session/types';

function journal() {
  const kept = new Map<string, string>();
  let reads = 0;
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    /** How many times a record's text was parsed, counted through JSON.parse of a record key's text. */
    parses: () => reads,
    countParses() {
      const parse = JSON.parse;
      JSON.parse = ((text: string, ...rest: never[]) => {
        if ([...kept.entries()].some(([k, v]) => k.startsWith('phone:') && v === text)) reads++;
        return parse(text, ...rest);
      }) as typeof JSON.parse;
      return () => {
        JSON.parse = parse;
      };
    },
  };
}

/** A log with `n` budgeted changes waiting. */
const log = (n: number) => ({
  steps: Array.from({ length: n }, (_, i) => ({ act: `a${i}` })),
  acts: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, facts: [{ key: `c${i}`, field: 'budgeted' }] })),
});

it('counts what waits in each budget, parsing an unchanged record once however often it is asked', () => {
  const j = journal();
  const storage = createPhoneStorage({ journal: j, durable: () => {}, newId: () => 'ID' } as unknown as Env);
  j.setItem('phones', JSON.stringify(['/a', '/b']));
  j.setItem('phone:/a', JSON.stringify({ log: log(2) }));
  j.setItem('phone:/b', JSON.stringify({ log: log(0) }));
  const restore = j.countParses();
  try {
    expect(storage.waitingAt()).toEqual(['/a']);
    expect(storage.waitingOf('/a')).toBe(2);
    const once = j.parses();
    for (let i = 0; i < 50; i++) storage.waitingAt();
    expect(j.parses()).toBe(once);
    // A change to a record is seen at once: counted again, never a stale count.
    j.setItem('phone:/b', JSON.stringify({ log: log(3) }));
    expect(storage.waitingAt()).toEqual(['/a', '/b']);
    expect(storage.waitingOf('/b')).toBe(3);
    j.setItem('phone:/a', JSON.stringify({ log: log(0) }));
    expect(storage.waitingAt()).toEqual(['/b']);
  } finally {
    restore();
  }
});
