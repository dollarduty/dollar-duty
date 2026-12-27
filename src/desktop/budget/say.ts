// What the Budget page tells a screen reader that nothing on screen says.

/** The month and category ("2026-11 id") a figure was just typed into, said once its row draws the change. */
let sayAfter: string | null = null;
export const sayOnceLanded = (cell: string) => {
  sayAfter = cell;
};
/** Whether `cell` is the one waiting to be said; asked once. */
export function landed(cell: string): boolean {
  if (sayAfter !== cell) return false;
  sayAfter = null;
  return true;
}

/** Says a line to a screen reader from the budget page's status region (BudgetPage), the same line again too. */
export function sayInBudget(text: string) {
  const region = document.getElementById('dd-budget-say');
  if (!region) return;
  region.textContent = '';
  requestAnimationFrame(() => {
    region.textContent = text;
  });
}
