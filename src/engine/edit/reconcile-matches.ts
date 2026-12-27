// Which uncleared transactions would close a reconcile's difference (Toolkit for YNAB's Reconciliation Assistance,
// reconcile-assistant/reconcileAssistantUtils.ts): every combination of them that adds up to it. Toolkit lists them as
// found; a long list has many that match by chance, so here the likeliest come first: everything up to a date (banks
// clear in order), then the fewest cleared or left out, the older first. Only suggestions: nothing is written here.
import { unitsOf } from './amount';

/** Every combination is searched up to this many rows (34 million, in halves); each row more doubles them. */
const EVERY = 25;
/** Of a longer list, the oldest this many are searched for small groups. */
const SMALL_GROUP_ROWS = 500;
/** Small-group matches looked at before giving up: a long list of equal amounts has millions. */
const ENOUGH = 100_000;
const KEPT = 100;

export interface MatchRow {
  date: string;
  amount: number;
  cleared: boolean;
  reconciled: boolean;
}

export interface Matches<T> {
  /** The likeliest first; each one's rows newest first, as a register shows them. */
  matches: T[][];
  /** There were more matches than are listed. */
  more: boolean;
  /** Too many rows to try every combination. */
  partial: boolean;
  /** The uncleared rows through the statement's date: 0 when there was nothing to try. */
  tried: number;
}

/** The uncleared rows through `date` whose amounts add up to `difference`. Later rows don't count toward the statement, so they are never offered. */
export function reconcileMatches<T extends MatchRow>(
  all: readonly T[],
  date: string,
  difference: number,
  digits: number,
): Matches<T> {
  const target = unitsOf(difference, digits);
  // A row of zero would join every match and change none.
  const rows = all
    .filter((r) => !r.cleared && !r.reconciled && r.date <= date && unitsOf(r.amount, digits) !== 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const n = rows.length;
  if (!n || target === 0) return { matches: [], more: false, partial: false, tried: n };
  const units = rows.map((r) => unitsOf(r.amount, digits));
  const best = new Best(n);

  // Everything up to a date: whole days only, since the order within one says nothing.
  let through = 0;
  for (let i = 0; i < n; i++) {
    through += units[i];
    if (through === target && (i === n - 1 || rows[i + 1].date !== rows[i].date)) best.add(-1, () => range(i + 1));
  }

  everyCombination(units.slice(0, EVERY), target, best);
  if (n > EVERY) {
    const some = units.slice(0, SMALL_GROUP_ROWS);
    smallGroups(some, target, (group) => best.add(best.score(group.length, sum(group)), () => group));
    // All but one, two or three.
    if (n <= SMALL_GROUP_ROWS) {
      const whole = sum(units);
      smallGroups(some, whole - target, (out) => {
        const left = new Set(out);
        if (out.length < n)
          best.add(best.score(n - out.length, (n * (n - 1)) / 2 - sum(out)), () =>
            range(n).filter((i) => !left.has(i)),
          );
      });
    }
  }
  const { found, more } = best.list();
  return { matches: found.map((ids) => ids.map((i) => rows[i]).reverse()), more, partial: n > EVERY, tried: n };
}

const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** The best-scored matches, kept a few hundred at a time, so a list with millions of them never holds them all. */
class Best {
  private kept: { score: number; ids: number[] }[] = [];
  private cutoff = Number.POSITIVE_INFINITY;
  private more = false;
  constructor(private n: number) {}

  /** Lower is likelier: the fewest rows cleared or left out, then clearing few over leaving few out, then the older rows. */
  score(size: number, indexSum: number): number {
    return Math.min(size, this.n - size) * 2 + (size * 2 > this.n ? 1 : 0) + indexSum / size / this.n;
  }

  add(score: number, ids: () => number[]) {
    if (score >= this.cutoff) {
      this.more = true;
      return;
    }
    this.kept.push({ score, ids: ids() });
    if (this.kept.length >= KEPT * 4) this.trim();
  }

  private trim() {
    const seen = new Set<string>();
    this.kept = this.kept
      .sort((a, b) => a.score - b.score)
      .filter(({ ids }) => {
        const key = ids.join();
        return !seen.has(key) && seen.add(key);
      });
    if (this.kept.length <= KEPT) return;
    this.more = true;
    this.kept.length = KEPT;
    this.cutoff = this.kept[KEPT - 1].score;
  }

  list() {
    this.trim();
    return { found: this.kept.map((k) => k.ids), more: this.more };
  }
}

/** Every combination of `units` that comes to `target`: the sums of one half looked up among the other's, so 25 rows take thousands of steps, not 34 million. */
function everyCombination(units: number[], target: number, best: Best) {
  const half = units.length >> 1;
  const low = sums(units.slice(0, half));
  const high = sums(units.slice(half));
  const bySum = new Map<number, number[]>();
  low.forEach((s, mask) => {
    const at = bySum.get(s);
    if (at) at.push(mask);
    else bySum.set(s, [mask]);
  });
  high.forEach((s, highMask) => {
    for (const lowMask of bySum.get(target - s) ?? []) {
      const mask = lowMask | (highMask << half);
      let size = 0;
      let indexSum = 0;
      for (let rest = mask; rest; rest &= rest - 1) {
        size++;
        indexSum += 31 - Math.clz32(rest & -rest);
      }
      best.add(best.score(size, indexSum), () => range(units.length).filter((i) => mask & (1 << i)));
    }
  });
}

/** The sum of each subset, by its bits. */
function sums(units: number[]): number[] {
  const out = new Array<number>(1 << units.length).fill(0);
  for (let mask = 1; mask < out.length; mask++)
    out[mask] = out[mask & (mask - 1)] + units[31 - Math.clz32(mask & -mask)];
  return out;
}

/** Groups of one, two and three that come to `target`. */
function smallGroups(units: number[], target: number, found: (ids: number[]) => void) {
  const at = new Map<number, number[]>();
  units.forEach((u, i) => {
    const same = at.get(u);
    if (same) same.push(i);
    else at.set(u, [i]);
  });
  let left = ENOUGH;
  for (const i of at.get(target) ?? []) found([i]);
  for (let i = 0; i < units.length; i++)
    for (const j of at.get(target - units[i]) ?? []) if (j > i && left-- > 0) found([i, j]);
  for (let i = 0; i < units.length && left > 0; i++)
    for (let j = i + 1; j < units.length && left > 0; j++)
      for (const k of at.get(target - units[i] - units[j]) ?? []) if (k > j && left-- > 0) found([i, j, k]);
}

/** What both views say about the matches. */
export const MATCH_WORDS = {
  heading: (count: number) =>
    count === 1
      ? 'This uncleared transaction equals the difference:'
      : `These ${count} uncleared transactions add up to the difference:`,
  none: (m: Pick<Matches<unknown>, 'partial' | 'tried'>, day: string) =>
    m.tried === 0
      ? `Every transaction through ${day} is already cleared.`
      : m.partial
        ? 'None of the combinations tried adds up to the difference.'
        : 'No uncleared transactions add up to the difference.',
  /** Which way the gap runs, said around its amount. */
  gap: (sign: number): [string, string] => [
    'Your statement has ',
    sign < 0 ? ' more going out than you’ve cleared.' : ' more coming in than you’ve cleared.',
  ],
  partial: 'With this many uncleared transactions, only the likelier combinations were tried.',
  place: (at: number, m: Pick<Matches<unknown>, 'matches' | 'more'>) =>
    `${at + 1} of ${m.matches.length}${m.more ? '+' : ''}`,
};
