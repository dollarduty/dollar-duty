// The Reports tab over the demo budget: what was spent, by category and over the months (tabs/reports/reports-view.tsx),
// in a right-to-left language and at the largest text size, where a figure's sign or digits are the first to go.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { SETS } from '../../fixtures/adversarial';
import { openTab, settled } from '../../fixtures/gestures';
import { expectLabelsWhole, expectSignsOnTheLeft } from '../../fixtures/money-checks';
import { adversarialLoader, demoLoader, loadingLoader, onBudget } from '../../fixtures/screen';
import { ReportsTab } from './reports-view';

const meta = {
  title: 'Screens/Reports',
  component: ReportsTab,
  ...onBudget(demoLoader),
  play: async ({ canvasElement }) => {
    await openTab(canvasElement, /^Reports/);
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Spending by Group' }));
    await waitFor(() => expect(canvasElement.querySelector('.report-total .money')).not.toBeNull());
    // Once the push has slid the report in.
    const page = canvasElement.querySelector('ios-page:last-of-type') as HTMLElement;
    await waitFor(() =>
      expect(Math.round(page.getBoundingClientRect().left)).toBe(
        Math.round(canvasElement.getBoundingClientRect().left),
      ),
    );
  },
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

export const Spending: Story = {};

/** Right to left, with an overspent month: each figure keeps its sign on the left of its digits. */
export const RightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.split)),
  globals: { dir: 'rtl' },
  play: async (context) => {
    await meta.play(context);
    await settled();
    await expectSignsOnTheLeft(context.canvasElement);
    await expect(context.canvasElement.querySelectorAll('.money').length).toBeGreaterThan(1);
  },
};

/** AX5 with the widest figures the budget takes: every figure whole, never cut. */
export const LargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async (context) => {
    await meta.play(context);
    await settled();
    // The pushed report only: the cards page parked beneath it sits shifted off the left edge, as iOS parks it.
    const page = context.canvasElement.querySelector('ios-page:last-of-type') as HTMLElement;
    await expect(await expectLabelsWhole(page, '.money')).toBeGreaterThan(0);
  },
};

/** AX5 on Budgeted vs. Spent, two figures to a row ("$5.00 of $20.00"): both whole. */
export const LargestTextBudgetedVsSpent: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async ({ canvasElement }) => {
    await openTab(canvasElement, /^Reports/);
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Budgeted vs. Spent' }));
    await settled();
    // Entertainment (A18), where the huge set's ₹999-crore outflow went.
    await userEvent.click(await within(canvasElement).findByRole('button', { name: /^Category/ }));
    await settled();
    await userEvent.click(
      (await within(canvasElement).findAllByRole('button', { name: /Entertainment/ })).at(-1) as HTMLElement,
    );
    await settled();
    const page = await waitFor(() => {
      const p = canvasElement.querySelector<HTMLElement>('ios-page:last-of-type');
      expect(p?.querySelector('.figure-pair')).toBeTruthy();
      return p as HTMLElement;
    });
    await waitFor(() =>
      expect(Math.round(page.getBoundingClientRect().left)).toBe(
        Math.round(canvasElement.getBoundingClientRect().left),
      ),
    );
    await settled();
    await expect(await expectLabelsWhole(page, '.figure-pair .money')).toBeGreaterThan(1);
  },
};

/** Before the budget is read: every report's name, dimmed, and none opens yet. */
export const Loading: Story = {
  ...onBudget(loadingLoader),
  play: async ({ canvasElement }) => {
    await openTab(canvasElement, /^Reports/);
    const body = await waitFor(() => {
      const el = canvasElement.querySelector<HTMLElement>('.reports-pending');
      if (!el) throw new Error('no pending list');
      return el;
    });
    await expect(body.hasAttribute('inert')).toBe(true);
    await expect(within(body).getByText('Spending Breakdown')).toBeInTheDocument();
    await expect(within(body).getByText('Budgeted vs. Spent')).toBeInTheDocument();
    await expect(canvasElement.querySelector('.add-fab')).toBeNull();
  },
};

/** The first page: Reflect-style cards, each with its headline figure and a chart of the last few months. */
const openCards = async (canvasElement: HTMLElement) => {
  await openTab(canvasElement, /^Reports/);
  await waitFor(() =>
    expect(
      canvasElement.querySelectorAll('.reflect-card svg[role="img"], .reflect-card svg[aria-hidden="true"]').length,
    ).toBeGreaterThan(2),
  );
  await settled();
};

export const Cards: Story = {
  play: async ({ canvasElement }) => {
    await openCards(canvasElement);
    const body = within(canvasElement);
    for (const name of [/^Spending Breakdown/, /^Income vs\. Expense/, /^Net Worth/])
      await expect(body.getByRole('button', { name })).toBeInTheDocument();
  },
};

/** The cards at AX5 with the widest figures the budget takes: every figure whole. */
export const CardsLargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async ({ canvasElement }) => {
    await openCards(canvasElement);
    await expect(await expectLabelsWhole(canvasElement, '.reflect-card .money')).toBeGreaterThan(0);
  },
};

/** The cards right to left: each figure keeps its sign on the left of its digits. */
export const CardsRightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.split)),
  globals: { dir: 'rtl' },
  play: async ({ canvasElement }) => {
    await openCards(canvasElement);
    await expectSignsOnTheLeft(canvasElement);
  },
};

const openSpending = async (canvasElement: HTMLElement) => {
  await openCards(canvasElement);
  await userEvent.click(within(canvasElement).getByRole('button', { name: /^Spending Breakdown/ }));
  const page = await waitFor(() => {
    const p = canvasElement.querySelector<HTMLElement>('ios-page:last-of-type');
    expect(p?.querySelector('.report-spent-card')).toBeTruthy();
    return p as HTMLElement;
  });
  await waitFor(() =>
    expect(Math.round(page.getBoundingClientRect().left)).toBe(Math.round(canvasElement.getBoundingClientRect().left)),
  );
  await settled();
  return page;
};

/** Spending at AX5 with the widest figures: the Total Spending card's figure and each row's whole, the spans in one row. */
export const SpendingLargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1' },
  play: async ({ canvasElement }) => {
    const page = await openSpending(canvasElement);
    await expect(await expectLabelsWhole(page, '.report-spent-card .money, .figure-row .money')).toBeGreaterThan(1);
    const spans = [...page.querySelectorAll<HTMLElement>('.report-spans button')];
    await expect(new Set(spans.map((b) => Math.round(b.getBoundingClientRect().top))).size).toBe(1);
    // Each span's name fits its segment.
    for (const b of spans) await expect(b.scrollWidth).toBeLessThanOrEqual(b.clientWidth);
  },
};

/** Spending right to left: figures keep their signs on the left, and the stepper's back button sits on the right. */
export const SpendingRightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.split)),
  globals: { dir: 'rtl' },
  play: async ({ canvasElement }) => {
    const page = await openSpending(canvasElement);
    await expectSignsOnTheLeft(page);
    const [back, , forward] = [...page.querySelectorAll<HTMLElement>('.report-range button')].map(
      (b) => b.getBoundingClientRect().left,
    );
    await expect(back).toBeGreaterThan(forward);
  },
};

const openReport = async (canvasElement: HTMLElement, card: RegExp) => {
  await openCards(canvasElement);
  await userEvent.click(within(canvasElement).getByRole('button', { name: card }));
  const page = await waitFor(() => {
    const p = canvasElement.querySelector<HTMLElement>('ios-page:last-of-type');
    expect(p?.querySelector('.report-overview svg.reflect-pickable')).toBeTruthy();
    return p as HTMLElement;
  });
  await waitFor(() =>
    expect(Math.round(page.getBoundingClientRect().left)).toBe(Math.round(canvasElement.getBoundingClientRect().left)),
  );
  await settled();
  return page;
};

/** Touching a month on a report's chart puts its figures in the head; touching it again goes back to the range. */
const pickTheFirstMonth = async (page: HTMLElement, whole: RegExp) => {
  const svg = page.querySelector<SVGSVGElement>('.report-overview svg.reflect-pickable') as SVGSVGElement;
  const head = page.querySelector('.report-overview-head') as HTMLElement;
  const box = svg.getBoundingClientRect();
  const first = box.left + 10;
  const touch = (type: string) =>
    svg.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: first, clientY: box.top + 40, pointerId: 1 }));
  touch('pointerdown');
  touch('pointerup');
  await waitFor(() => expect(head.textContent).not.toMatch(whole));
  await expect(svg.querySelectorAll('.reflect-month.dim, .reflect-point.dim').length).toBeGreaterThan(0);
  touch('pointerdown');
  touch('pointerup');
  await waitFor(() => expect(head.textContent).toMatch(whole));
};

export const NetWorthPage: Story = {
  play: async ({ canvasElement }) => {
    const page = await openReport(canvasElement, /^Net Worth/);
    await pickTheFirstMonth(page, /End of/);
  },
};

export const IncomeExpensePage: Story = {
  play: async ({ canvasElement }) => {
    const page = await openReport(canvasElement, /^Income vs\. Expense/);
    await pickTheFirstMonth(page, /to/);
  },
};

/** Right to left: the head's figures keep their signs on the left, and the first month is on the right. */
export const NetWorthRightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.split)),
  globals: { dir: 'rtl' },
  play: async ({ canvasElement }) => {
    const page = await openReport(canvasElement, /^Net Worth/);
    await expectSignsOnTheLeft(page.querySelector('.report-overview') as HTMLElement);
  },
};

export const AgeOfMoneyPage: Story = {
  play: async ({ canvasElement }) => {
    await openCards(canvasElement);
    await userEvent.click(within(canvasElement).getByRole('button', { name: /^Age of Money/ }));
    const page = await waitFor(() => {
      const p = canvasElement.querySelector<HTMLElement>('ios-page:last-of-type');
      expect(p?.querySelector('.report-overview svg.reflect-pickable')).toBeTruthy();
      return p as HTMLElement;
    });
    await waitFor(() =>
      expect(Math.round(page.getBoundingClientRect().left)).toBe(
        Math.round(canvasElement.getBoundingClientRect().left),
      ),
    );
    await settled();
    await pickTheFirstMonth(page, /Current/);
  },
};

/** Age of Money right to left: the days stay in order, and older months sit to the right of newer ones. */
export const AgeOfMoneyRightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.split)),
  globals: { dir: 'rtl' },
  play: async ({ canvasElement }) => {
    await openCards(canvasElement);
    await userEvent.click(within(canvasElement).getByRole('button', { name: /^Age of Money/ }));
    const page = await waitFor(() => {
      const p = canvasElement.querySelector<HTMLElement>('ios-page:last-of-type');
      expect(p?.querySelector('.report-age-card svg.reflect-pickable')).toBeTruthy();
      return p as HTMLElement;
    });
    await waitFor(() =>
      expect(Math.round(page.getBoundingClientRect().left)).toBe(
        Math.round(canvasElement.getBoundingClientRect().left),
      ),
    );
    await settled();
    const points = [...page.querySelectorAll<SVGCircleElement>('.report-age-card svg circle.reflect-point')];
    await expect(points.length).toBe(2);
    await expect(points[0].getBoundingClientRect().left).toBeGreaterThan(points[1].getBoundingClientRect().left);
    await expect(page.querySelector('.report-age-days')?.textContent).toMatch(/\d+ days?$/);
  },
};
