// How a search box finds a payee or a category by what was typed, the same on the phone and on desktop. Forgiving the
// way a phone keyboard needs: case, accents, spaces and punctuation don't count ("mcdonalds" finds McDonald's), any
// part of a name matches ("bucks" finds Starbucks), word starts may stand for the words ("wf" or "whfo" finds Whole
// Foods), and from four letters on one slip is forgiven (a wrong, missing, extra or swapped letter: "starbuks").
// Closer matches rank first.

/** How well `name` matches `query`: lower is better, null when it doesn't. An empty query matches everything at 0. */
export function findScore(name: string, query: string): number | null {
  const q = squash(query);
  if (!q) return 0;
  const words = fold(name)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const text = words.join('');
  if (!text) return null;
  if (text === q) return 0;
  if (text.startsWith(q)) return 1;
  const starts: number[] = [];
  let at = 0;
  for (const w of words) {
    starts.push(at);
    at += w.length;
  }
  if (starts.some((s) => text.startsWith(q, s))) return 2;
  if (text.includes(q)) return 3;
  if (byWordStarts(words, q)) return 4;
  if (
    q.length >= 4 &&
    starts.some((s) => [q.length - 1, q.length, q.length + 1].some((n) => withinOneSlip(text.slice(s, s + n), q)))
  )
    return 5;
  return null;
}

/** The items whose name matches, best first; equal matches keep their order. */
export function findAll<T>(items: readonly T[], query: string, name: (item: T) => string): T[] {
  if (!squash(query)) return [...items];
  return items
    .map((item, i) => ({ item, i, score: findScore(name(item), query) }))
    .filter((x): x is { item: T; i: number; score: number } => x.score !== null)
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .map((x) => x.item);
}

/**
 * Categories matching by their own name or their group's, kept together by group: the group with the best match comes
 * first, and inside a group the best match first. Equal matches keep the budget's order.
 */
export function findCategories<T extends { name: string; group: string }>(
  categories: readonly T[],
  query: string,
): T[] {
  if (!squash(query)) return [...categories];
  const scored = categories.flatMap((c, i) => {
    const own = findScore(c.name, query);
    const group = findScore(c.group, query);
    const score = own === null ? group : group === null ? own : Math.min(own, group);
    return score === null ? [] : [{ c, i, score }];
  });
  // Each group's best score, and where it first appears in the budget.
  const groups = new Map<string, { score: number; at: number }>();
  for (const x of scored) {
    const g = groups.get(x.c.group);
    if (!g) groups.set(x.c.group, { score: x.score, at: x.i });
    else g.score = Math.min(g.score, x.score);
  }
  return scored
    .sort((a, b) => {
      const ga = groups.get(a.c.group) ?? { score: 0, at: 0 };
      const gb = groups.get(b.c.group) ?? { score: 0, at: 0 };
      return ga.score - gb.score || ga.at - gb.at || a.score - b.score || a.i - b.i;
    })
    .map((x) => x.c);
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
const squash = (s: string) => fold(s).replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether `q` is spelled by the starts of two or more of the words, in order ("wf", "whfo", "hdep"). */
function byWordStarts(words: string[], q: string): boolean {
  const go = (qi: number, wi: number, used: number): boolean => {
    if (qi === q.length) return used >= 2;
    for (let w = wi; w < words.length; w++) {
      const word = words[w];
      for (let k = 1; k <= word.length && qi + k <= q.length && word[k - 1] === q[qi + k - 1]; k++)
        if (go(qi + k, w + 1, used + 1)) return true;
    }
    return false;
  };
  return go(0, 0, 0);
}

/** Whether `a` and `b` differ by at most one letter changed, added, dropped, or two neighbours swapped. */
function withinOneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  const rest = (x: number, y: number) => a.slice(x) === b.slice(y);
  return (
    rest(i + 1, i + 1) ||
    rest(i + 1, i) ||
    rest(i, i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(i + 2, i + 2))
  );
}
