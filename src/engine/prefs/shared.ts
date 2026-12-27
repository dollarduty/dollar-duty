// The settings that belong to how a person works with a budget, not to the device they hold: kept with the budget, so
// they come back after signing out and on every device (engine/budget/session/kept-settings.ts). The device keeps its own copy, which
// is what the screens read, so they work before the budget is read and offline.
//
// What belongs to the device stays on it: light or dark, haptics, hidden amounts, panel widths, the view, opening to a
// new transaction.

/** Each shared setting by the name it has in the budget's files; the names are kept there, so they never change. */
export const SHARED_SETTINGS = [
  'autofill.category',
  'autofill.memo',
  'autofill.amount',
  'saveOnEnter',
  'deselectOnSave',
  'mathKeys',
  'bars',
] as const;
export type SharedName = (typeof SHARED_SETTINGS)[number];
export type Shared = Record<SharedName, boolean>;
