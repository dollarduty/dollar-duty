// The desktop's Reports, the real page, for what one report must share with the others and what a press on a chart does.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

// The money audit knows the budget's own figures, not a report's sums: those are held to the engine in test/desktop.
const meta = { title: 'Desktop/Reports', ...STATES.typical, parameters: { moneyAudit: false } } satisfies Meta;
export default meta;
type Story = StoryObj;

/** The Income heading sits right under the months, with no space above it, and the months stay while the rows scroll. */
export const IncomeVExpense: Story = {
  render: desktopAt({ hash: '#/reports/income-expense' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const height = (name: string) => page.getByRole('button', { name }).closest('tr')!.getBoundingClientRect().height;
    await page.findByRole('button', { name: 'Income' }, { timeout: 10_000 });
    await expect(height('Income')).toBeLessThan(height('Expenses'));
    const scroller = canvasElement.querySelector<HTMLElement>('.dd-report-scroll')!;
    const body = scroller.querySelector('tbody')!;
    // As many made-up rows as a long budget has.
    for (let i = 0; i < 60; i++) body.append(body.lastElementChild!.cloneNode(true));
    const month = scroller.querySelector('thead th')!;
    const top = month.getBoundingClientRect().top;
    scroller.scrollTop = 300;
    await expect(scroller.scrollTop).toBe(300);
    await expect(Math.abs(month.getBoundingClientRect().top - top)).toBeLessThan(2);
  },
};
export const AgeOfMoneyDark: Story = {
  globals: { theme: 'dark' },
  render: desktopAt({ hash: '#/reports/age-of-money' }),
};

/** A press on a group opens its categories. A press on a flow, or Enter on a category, opens what is behind it under the
 *  chart, far enough in to be seen. */
export const IncomeBreakdown: Story = {
  render: desktopAt({ hash: '#/reports/income-breakdown' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const groups = () =>
      [...canvasElement.querySelectorAll('.dd-ib-node rect[data-kind="expense"]')].map((bar) => bar.closest('g')!);
    await waitFor(() => expect(groups().length).toBeGreaterThan(0), { timeout: 10_000 });
    await expect(canvasElement.querySelector('.dd-ib-link[data-kind="sub"]')).toBeNull();
    const sub = () => page.queryByRole('button', { name: /^🛒 Groceries .*show transactions/ });
    for (let i = 0; !sub() && i < groups().length; i++) {
      await userEvent.click(groups()[i]);
      await waitFor(() => expect(groups()[i]).toHaveAttribute('aria-pressed', 'true'));
    }
    const groceries = sub()!;
    groceries.focus();
    await userEvent.keyboard('{Enter}');
    const list = await page.findByRole('region', { name: 'Transactions' });
    await expect(within(list).getAllByRole('link').length).toBeGreaterThan(0);
    const scroller = canvasElement.querySelector('.dd-spend-page')!;
    await waitFor(() =>
      expect(list.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().bottom - 100),
    );
    await userEvent.click(within(list).getByRole('button', { name: 'Close' }));
    await expect(page.queryByRole('region', { name: 'Transactions' })).toBeNull();
    const flow = canvasElement.querySelector('.dd-ib-link[data-kind="expense"]')!;
    await userEvent.click(flow);
    await expect(await page.findByRole('region', { name: 'Transactions' })).toBeVisible();
    await expect(canvasElement.querySelector('.dd-ib-link[data-kind="sub"]')).not.toBeNull();
  },
};

/** A part of a Trends bar has its pop-up over itself, its arrow on it, and a press lists what is behind it beside the
 *  chart, without scrolling the page. */
export const SpendingTrends: Story = {
  render: desktopAt({ hash: '#/reports/trends' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const parts = await page.findAllByRole('button', { name: /show transactions$/ }, { timeout: 10_000 });
    const last = parts.at(-1)!;
    await waitFor(() => expect(last.getBoundingClientRect().height).toBeGreaterThan(0));
    await userEvent.hover(last);
    const tip = await waitFor(() => {
      const found = canvasElement.querySelector<HTMLElement>('.dd-trends-tip');
      if (!found) throw new Error('no pop-up yet');
      return found;
    });
    await waitFor(() => {
      const box = tip.getBoundingClientRect();
      const bar = last.getBoundingClientRect();
      const arrow = box.left + Number.parseFloat(getComputedStyle(tip, '::after').left);
      expect(box.bottom).toBeLessThanOrEqual(bar.top);
      expect(arrow).toBeGreaterThan(bar.left);
      expect(arrow).toBeLessThan(bar.right);
    });
    await userEvent.click(last);
    const list = await page.findByRole('region', { name: 'Transactions' });
    await expect(within(list).getAllByRole('link').length).toBeGreaterThan(0);
    const card = canvasElement.querySelector('.dd-trends-card')!;
    await waitFor(() =>
      expect(list.getBoundingClientRect().left).toBeGreaterThanOrEqual(card.getBoundingClientRect().right),
    );
    await expect(canvasElement.querySelector('.dd-spend-page')!.scrollTop).toBe(0);
    // The narrower chart is drawn anew, so the part is found again by its name.
    const name = last.getAttribute('aria-label')!;
    const part = () => page.getByRole('button', { name });
    await waitFor(() => expect(last).not.toBeInTheDocument());
    await waitFor(() => expect(part()).toHaveAttribute('aria-pressed', 'true'));
    const narrow = part();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page.queryByRole('region', { name: 'Transactions' })).toBeNull());
    await waitFor(() => expect(narrow).not.toBeInTheDocument());
    // From the keyboard, the focus stays on the part as the panel comes and goes.
    part().focus();
    for (const key of ['{Enter}', '{Escape}']) {
      const was = part();
      await userEvent.keyboard(key);
      await waitFor(() => expect(was).not.toBeInTheDocument());
      await waitFor(() => expect(part()).toHaveFocus());
    }
  },
};

/** A long list of transactions scrolls inside its card, which fits the window, and a short one keeps the wheel too. */
export const TransactionsScrollInside: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const row = await waitFor(
      () => {
        const found = canvasElement.querySelector<HTMLElement>('.dd-spend-table tr[aria-selected]');
        if (!found) throw new Error('no rows yet');
        return found;
      },
      { timeout: 10_000 },
    );
    await userEvent.click(row);
    const panel = await page.findByRole('region', { name: 'Transactions' });
    const list = within(panel).getByRole('list');
    // True when the page may not scroll for it.
    const kept = () => !list.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    await expect(list.scrollHeight).toBe(list.clientHeight);
    await expect(kept()).toBe(true);
    // As many made-up rows as a busy category has.
    for (let i = 0; i < 60; i++) list.append(list.firstElementChild!.cloneNode(true));
    await expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
    await expect(kept()).toBe(false);
    await expect(getComputedStyle(list).overscrollBehaviorY).toBe('contain');
    const scroller = canvasElement.querySelector<HTMLElement>('.dd-spend-page')!;
    await expect(panel.getBoundingClientRect().height).toBeLessThan(scroller.clientHeight);
    // Its scrollbar takes its room from the rows' padding, so the figures still end where the total's does.
    const end = (inside: string) => panel.querySelector(`${inside} .dd-spend-figure`)!.getBoundingClientRect().right;
    await waitFor(() => expect(Math.abs(end('.dd-spend-tx-list') - end('.dd-spend-tx-foot'))).toBeLessThan(1));
    const total = within(panel).getByText('Total');
    const before = total.getBoundingClientRect().top;
    list.scrollTop = 300;
    await expect(list.scrollTop).toBe(300);
    await expect(total.getBoundingClientRect().top).toBe(before);
    await expect(scroller.scrollTop).toBe(0);
  },
};

/** The Spending report, once its ring's names are in. */
async function spending(canvas: HTMLElement) {
  return waitFor(
    () => {
      const label = canvas.querySelector<SVGTextElement>('.dd-ring-label[data-in]');
      if (!label) throw new Error('no name on the ring yet');
      return label;
    },
    { timeout: 10_000 },
  );
}

/** A slice is lit only while the pointer is on the ring: its hole and the space around it light nothing. */
export const RingHoverEnds: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const ring = canvasElement.querySelector('.dd-ring')!;
    const svg = ring.querySelector('svg')!;
    const arc = ring.querySelector<SVGGElement>('.dd-arc')!;
    const track = ring.querySelector('.dd-ring-track')!.getBoundingClientRect();
    const box = svg.getBoundingClientRect();
    const middle = { clientX: track.x + track.width / 2, clientY: track.y + track.height / 2 };
    const places = {
      hole: { target: svg, coords: middle },
      corner: { target: svg, coords: { clientX: box.left + 2, clientY: box.top + 2 } },
    };
    for (const place of Object.values(places)) {
      await userEvent.hover(arc);
      await waitFor(() => expect(arc).toHaveAttribute('data-lit'));
      await userEvent.pointer(place);
      await waitFor(() => expect(arc).not.toHaveAttribute('data-lit'));
    }
  },
};

/** A right click on a row opens no menu of ours: Exclude is in the row. */
export const RowRightClick: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const row = canvasElement.querySelector('.dd-spend-table tbody tr')!;
    await userEvent.pointer({ keys: '[MouseRight]', target: row });
    await expect(within(document.body).queryByRole('menu')).toBeNull();
    await expect(row.querySelector('.dd-spend-exclude')).not.toBeNull();
  },
};

/** An excluded row stays in its place, greyed, with its name alone; its eye brings back that one, however many are out. */
export const ExcludedRows: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const page = within(canvasElement);
    const list = () => canvasElement.querySelector<HTMLElement>('.dd-spend-table')!;
    const names = () => [...list().querySelectorAll('tbody .dd-spend-label')].map((el) => el.textContent);
    const total = () => list().querySelector('tfoot .dd-spend-figure')!.textContent;
    const before = { names: names(), total: total() };
    const [first, second] = before.names as string[];
    const press = async (name: string) => {
      const row = [...list().querySelectorAll('tbody tr')].find(
        (tr) => tr.querySelector('.dd-spend-label')?.textContent === name,
      )!;
      await userEvent.hover(row);
      await userEvent.click(row.querySelector('.dd-spend-exclude')!);
    };
    await press(first);
    await page.findByRole('button', { name: `Include ${first}` });
    const oneOut = total();
    await expect(oneOut).not.toBe(before.total);
    await press(second);
    const back = await page.findByRole('button', { name: `Include ${second}` });
    await expect(names()).toEqual(before.names);
    const row = back.closest('tr')!;
    await expect(row.querySelector('.money, .dd-share, .dd-spend-bar-fill')).toBeNull();
    // The keyboard brings one back, and keeps its place in the list.
    back.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(page.queryByRole('button', { name: `Include ${second}` })).toBeNull());
    await expect(total()).toBe(oneOut);
    await expect(page.getByRole('button', { name: `Include ${first}` })).toBeVisible();
    await expect(page.getByRole('grid', { name: 'Spending' })).toHaveFocus();
    await press(first);
    await waitFor(() => expect(total()).toBe(before.total));
    await expect(names()).toEqual(before.names);
  },
};

/** With every row excluded, the list still holds them all, so any can come back. */
export const AllExcluded: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Groups' }));
    const next = () =>
      canvasElement.querySelector<HTMLElement>('.dd-spend-table tbody tr[aria-selected] .dd-spend-exclude');
    await waitFor(() => expect(canvasElement.querySelector('.dd-spend-table thead')).toHaveTextContent('Groups'));
    const count = canvasElement.querySelectorAll('.dd-spend-table tbody tr[data-flip]').length;
    for (let button = next(); button; button = next()) {
      const out = canvasElement.querySelectorAll('.dd-spend-out').length;
      await userEvent.click(button);
      await waitFor(() => expect(canvasElement.querySelectorAll('.dd-spend-out').length).toBe(out + 1));
    }
    await expect(canvasElement.querySelectorAll('.dd-spend-out').length).toBe(count);
  },
};
