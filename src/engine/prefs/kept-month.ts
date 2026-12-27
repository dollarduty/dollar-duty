// The month last used in each budget, so an app that was closed opens on it again. One place for both views. The current
// month is kept as nothing: someone who was on it wants the current month next time too, not the one it was then.
import type { Settings } from './index';

const section = (settings: Pick<Settings, 'section'>) =>
  settings.section<{ months: Record<string, string> }>('budget-month', { months: {} });

/** The month kept for each budget, by its path. */
export function keptMonths(settings: Pick<Settings, 'section'>): Record<string, string> {
  const { months } = section(settings).get();
  return months && typeof months === 'object' ? months : {};
}

/** Keeps `month` as the one last used in the budget at `path`; the current month, or null, forgets it. */
export function keepMonth(
  settings: Pick<Settings, 'section'>,
  path: string,
  month: string | null,
  thisMonth: string,
): void {
  const { [path]: was, ...rest } = keptMonths(settings);
  const next = month === thisMonth ? null : month;
  if ((was ?? null) !== next) section(settings).set({ months: next ? { ...rest, [path]: next } : rest });
}
