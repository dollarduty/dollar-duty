// How a figure fits a fixed-width column. The column never grows, so a
// pill can never run into the column beside it or the next page of a pager; instead the text shrinks. It stops
// shrinking at 11 px, Apple's minimum, by falling back on a shorter form of the same figure (an amount without its
// ".00") when it has one. The figure is never rounded.

export const FLOOR_PX = 11;

export interface Fit {
  text: string;
  /** Font size in px. */
  size: number;
}

/**
 * @param full the figure as desktop writes it, "-₹10,16,000.00"
 * @param whole the same without decimals when they are all zero, "-₹10,16,000"; null otherwise
 * @param room the column's inner width in px
 * @param base the font size the column is styled with, in px
 * @param width the text's width at a font size. Not proportional to the size: the system font tracks looser
 *   when smaller, so the size is measured again until it fits.
 */
export function fitText(
  full: string,
  whole: string | null,
  room: number,
  base: number,
  width: (text: string, size: number) => number,
): Fit {
  const steps = fitSteps(full, whole, room, base);
  let step = steps.next();
  while (!step.done) step = steps.next(width(...step.value));
  return step.value;
}

/**
 * The same rule a measurement at a time: it yields the text and size it needs the width of, and is sent that width.
 * Many figures can then be fitted in lockstep, every one's text set before any is measured, so a screen of them
 * costs the browser a layout a round rather than one a measurement.
 */
export function* fitSteps(
  full: string,
  whole: string | null,
  room: number,
  base: number,
): Generator<[text: string, size: number], Fit, number> {
  function* at(text: string): Generator<[string, number], number, number> {
    if (room <= 0) return base;
    let size = base;
    for (let i = 0; i < 10; i++) {
      const w = yield [text, size];
      if (w <= room) break;
      // A hair under the proportional size, so a near miss does not need another round.
      size = (size * room) / w - 0.01;
    }
    return Math.max(1, size);
  }
  const size = yield* at(full);
  if (size >= FLOOR_PX || whole === null) return { text: full, size };
  return { text: whole, size: yield* at(whole) };
}
