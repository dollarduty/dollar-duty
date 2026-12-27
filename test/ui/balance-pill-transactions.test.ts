// @vitest-environment happy-dom
// Tapping a category's balance pill on the Budget tab shows the month's transactions behind it (desktop's
// "Click to see transactions"); tapping the rest of the row still opens the number pad.
import { act } from '../support/render';
import '../support/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { category, mountPlan, monthOf } from '../support/plan';
import { clearPhone } from '../support/provider';

let open: ReturnType<typeof mountPlan>[] = [];
afterEach(() => {
  for (const m of open) m.unmount();
  open = [];
  clearPhone();
  for (const s of document.querySelectorAll('ios-sheet')) s.remove();
});

function mount() {
  const plan = mountPlan({
    categories: [category('A1', 'Bills', 'Rent')],
    months: [monthOf('2026-10', { A1: [10_000, -4_000, 6_000] })],
  });
  open.push(plan);
  return plan;
}
const sheetLabels = () => [...document.querySelectorAll('ios-sheet')].map((s) => s.getAttribute('label'));

describe('the balance pill', () => {
  it("opens the category's transactions for the month, not the number pad", async () => {
    const plan = mount();
    await act(() => plan.root.querySelector<HTMLElement>('.cat-avail .avail')!.click());
    expect(sheetLabels()).toEqual(['Rent, October']);
    expect(plan.root.querySelector('.cat-row.editing')).toBeNull();
  });

  it('leaves the rest of the row opening the number pad', async () => {
    const plan = mount();
    await act(() => plan.root.querySelector<HTMLElement>('.cat-name')!.click());
    expect(sheetLabels()).toEqual([]);
    expect(plan.root.querySelector('.cat-row.editing')).not.toBeNull();
  });
});
