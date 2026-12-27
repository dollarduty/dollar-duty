// The budget's version as an agent read it, so a write can refuse when another device changed the budget since. Every
// record carries the version of its last change, "<device letter>-<counter>"; the highest counter of each other device
// is what that device has done. This device's own letter is left out: the agent's own writes don't make its read stale.
import type { AgentContext } from './types';

/** What this device's own changes carry until a sync gives them its letter (budget/changes/log.ts). */
const UNSYNCED = 'phone';

function counters(ctx: AgentContext): Map<string, number> {
  const mine = ctx.budget.deviceLetter();
  const out = new Map<string, number>();
  for (const record of ctx.budget.ledger().records().values()) {
    const m = /^([^-]+)-(\d+)$/.exec(record.revision);
    if (!m || m[1] === mine || m[1] === UNSYNCED) continue;
    const n = Number(m[2]);
    if (n > (out.get(m[1]) ?? -1)) out.set(m[1], n);
  }
  return out;
}

/** The version of a budget no other device has changed: a new one's. Never blank, so it can be passed back. */
const UNCHANGED = '0';

/** The budget's version now, such as "A-1043.B-88": pass it back with `--expect` on a write. */
export function budgetVersion(ctx: AgentContext): string {
  const parts = [...counters(ctx)]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([letter, n]) => `${letter}-${n}`);
  return parts.join('.') || UNCHANGED;
}

/** Refuses a write when another device changed the budget after `expected` was read. */
export function requireVersion(ctx: AgentContext, expected: string): void {
  const seen = new Map<string, number>();
  for (const part of expected === UNCHANGED ? [] : expected.split('.').filter(Boolean)) {
    const m = /^([^-]+)-(\d+)$/.exec(part);
    if (!m) throw new Error(`Not a budget version: ${expected}. Use the version a read printed.`);
    seen.set(m[1], Number(m[2]));
  }
  const changed = [...counters(ctx)].filter(([letter, n]) => n > (seen.get(letter) ?? -1)).map(([letter]) => letter);
  if (changed.length)
    throw new Error(
      `The budget changed on another device (${changed.join(', ')}) since version ${expected || '(empty)'} was read, so nothing was written. Read it again, check, and retry with --expect ${budgetVersion(ctx)}.`,
    );
}
