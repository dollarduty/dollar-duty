// YNAB 4's calculator keys in an amount as a person meets them: with the figure
// in the field, + × ÷ (and − when the figure isn't zero) go on from it, as its calculator opened with the figure and the
// key, rather than type over it. Here the key is added after the figure, and the field's sum ("40+5") does the rest.

/** A key that works on the figure: + * / always, - only where `minus` (a budget cell keeps "-5" as minus five). */
const OPS = new Set(['+', '*', '/']);

/**
 * Whether `key`, typed into a field holding `value` with the whole of it selected (as a field opens), should go on
 * from the figure: the caret goes to the end, and the key is typed after it. Text partly selected or typed into is left alone.
 */
export function continuesSum(
  key: string,
  value: string,
  start: number | null,
  end: number | null,
  minus: boolean,
): boolean {
  const figure = value.trim();
  if (!figure || start !== 0 || end !== value.length) return false;
  if (OPS.has(key)) return true;
  return minus && key === '-' && /[1-9]/.test(figure);
}
