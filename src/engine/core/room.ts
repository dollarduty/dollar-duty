// Making room for a new item in a list ordered by whole numbers.

const MIN = -2147483648;
const MAX = 2147483647;
/** Free numbers wanted at the place for each item moved, else one more is moved: a big move should not be needed again soon. */
const GENEROUS = 32;

/** `indexes` rise strictly. New indexes in the same order with at least one free whole number between `at` and `at + 1`
 *  (or, when `at` is last, between it and 2147483647), or null when no numbers in range allow it. Never changes its input. */
export function makeRoom(indexes: readonly number[], at: number): number[] | null {
  if (!(at in indexes)) return null;
  const next = at + 1 < indexes.length ? indexes[at + 1] : MAX;
  if (next - indexes[at] > 1) return [...indexes];
  return moveDown(indexes, at, next) ?? moveLaterUp(indexes, at);
}

/** Moves `at`, and as many before it as needed, down from `next`. Null when there is no room before. */
function moveDown(indexes: readonly number[], at: number, next: number): number[] | null {
  let fewest: number[] | null = null;
  for (let moved = 1; moved <= at + 1; moved++) {
    const first = at + 1 - moved;
    const previous = first > 0 ? indexes[first - 1] : MIN - 1;
    const free = next - previous - 1 - moved;
    if (free < 1) continue;
    const gap = Math.ceil(free / 2);
    const generous = gap >= GENEROUS * moved;
    if (fewest && !generous) continue;
    const result = [...indexes];
    // Half of what is free goes to the place asked for, where more will likely follow; the rest is shared by those moved.
    for (let i = 0; i < moved; i++) {
      result[first + i] = previous + 1 + i + Math.floor(((free - gap) * (i + 1)) / moved);
    }
    if (generous) return result;
    fewest = result;
  }
  return fewest;
}

/** Moves those after `at` up: the same job seen in a mirror. x -> -1 - x turns the range of numbers onto itself. */
function moveLaterUp(indexes: readonly number[], at: number): number[] | null {
  const mirror = (list: readonly number[]) => list.map((x) => -1 - x).reverse();
  const mirrored = moveDown(mirror(indexes), indexes.length - 2 - at, -1 - indexes[at]);
  return mirrored && mirror(mirrored);
}
