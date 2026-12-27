// The desktop's Reports, the real page, for what one report must share with the others and what a press on a chart does.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { notIn } from './ink';
import { STATES } from './states';

// The money audit knows the budget's own figures, not a report's sums: those are held to the engine in test/desktop.
const meta = { title: 'Desktop/Reports', ...STATES.typical, parameters: { moneyAudit: false } } satisfies Meta;
export default meta;
type Story = StoryObj;

/** Income v. Expense starts as far under the tabs, and as far in, as Net Worth does, with the same months picker. */
export const IncomeVExpense: Story = {
  render: desktopAt({ hash: '#/reports/net-worth' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const place = async () => {
      const months = await page.findByRole('group', { name: 'Months' }, { timeout: 10_000 });
      const tabs = canvasElement.querySelector('.dd-tabs')!.getBoundingClientRect();
      const card = await waitFor(() => {
        const found = canvasElement.querySelector('.dd-spend-page .dd-surface');
        if (!found) throw new Error('no chart card yet');
        return found.getBoundingClientRect();
      });
      const box = months.getBoundingClientRect();
      return { under: Math.round(box.top - tabs.bottom), months: Math.round(box.left), card: Math.round(card.left), width: Math.round(card.width) };
    };
    const others = await place();
    await userEvent.click(page.getByRole('button', { name: 'Income v. Expense' }));
    await waitFor(() => expect(page.getByRole('button', { name: 'Income v. Expense' })).toHaveAttribute('aria-pressed', 'true'));
    await expect(others).toEqual(await place());
  },
};

/** Age of Money is drawn in the colour the other reports start with, and its area is quieter than its line. */
export const AgeOfMoney: Story = {
  globals: { theme: 'dark' },
  render: desktopAt({ hash: '#/reports/net-worth' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const line = (name: string) =>
      waitFor(
        () => {
          const found = canvasElement.querySelector(name);
          if (!found) throw new Error(`no ${name} yet`);
          return getComputedStyle(found);
        },
        { timeout: 10_000 },
      );
    const first = (await line('.dd-nw-swatch')).backgroundColor;
    await userEvent.click(page.getByRole('button', { name: 'Age of Money' }));
    await expect((await line('.recharts-area-curve')).stroke).toBe(first);
    await expect(Number((await line('.recharts-area-area')).fillOpacity)).toBeLessThan(1);
  },
};

/** A press on a flow, or Enter on a category, opens what is behind it under the chart, far enough in to be seen. */
export const IncomeBreakdown: Story = {
  render: desktopAt({ hash: '#/reports/income-breakdown' }),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const groceries = await page.findByRole('button', { name: /^🛒 Groceries .*show transactions/ }, { timeout: 10_000 });
    groceries.focus();
    await userEvent.keyboard('{Enter}');
    const list = await page.findByRole('region', { name: 'Transactions' });
    await expect(within(list).getAllByRole('link').length).toBeGreaterThan(0);
    const scroller = canvasElement.querySelector('.dd-spend-page')!;
    await waitFor(() => expect(list.getBoundingClientRect().top).toBeLessThan(scroller.getBoundingClientRect().bottom - 100));
    await userEvent.click(within(list).getByRole('button', { name: 'Close' }));
    await expect(page.queryByRole('region', { name: 'Transactions' })).toBeNull();
    const flow = canvasElement.querySelector('.dd-ib-link[data-kind="sub"]')!;
    await userEvent.click(flow);
    await expect(await page.findByRole('region', { name: 'Transactions' })).toBeVisible();
  },
};

/** A part of a Trends bar has its pop-up over itself, its arrow on it, and a press lists what is behind it. */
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
    await expect(last).toBeInTheDocument();
    await expect(last).toHaveAttribute('aria-pressed', 'true');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page.queryByRole('region', { name: 'Transactions' })).toBeNull());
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

/** A slice that is chosen moves out, and its name with it, so the two keep the gap they have at rest. */
export const RingNames: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    const label = await spending(canvasElement);
    // The largest slice is drawn first, as its name is.
    const arc = canvasElement.querySelector<SVGGElement>('.dd-arc')!;
    const at = (el: Element) => {
      const box = el.getBoundingClientRect();
      return { x: box.x, y: box.y };
    };
    const before = { arc: at(arc), label: at(label) };
    await userEvent.click(arc);
    await waitFor(() => expect(arc).toHaveAttribute('data-chosen'));
    await waitFor(() => {
      const moved = { x: at(arc).x - before.arc.x, y: at(arc).y - before.arc.y };
      expect(Math.hypot(moved.x, moved.y)).toBeGreaterThan(4);
      expect(at(label).x - before.label.x).toBeCloseTo(moved.x, 0);
      expect(at(label).y - before.label.y).toBeCloseTo(moved.y, 0);
    });
  },
};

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

/** One line under the tabs, as wide as the page: a second, shorter one would end in a step before the edge. */
export const TabsLine: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const page = canvasElement.querySelector('.dd-spend-wrap')!;
    const lines = [...canvasElement.querySelectorAll('.dd-reports-head, .dd-tabs, .dd-spend-wrap')].flatMap((el) => {
      const style = getComputedStyle(el);
      const under = el !== page;
      return Number.parseFloat(under ? style.borderBottomWidth : style.borderTopWidth) > 0 ? [Math.round(el.getBoundingClientRect().width)] : [];
    });
    await expect(lines).toEqual([Math.round(page.getBoundingClientRect().width)]);
  },
};

/** Everything to press in a report's bar is one kind of button: the months, their arrows and Export as the filters are. */
export const BarButtons: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const look = (el: Element) => {
      const s = getComputedStyle(el);
      return { fill: s.backgroundColor, edge: s.borderTopColor, ink: s.color, lift: s.boxShadow, height: Math.round(el.getBoundingClientRect().height) };
    };
    const filter = look(within(canvasElement).getByRole('button', { name: 'All categories' }));
    // An arrow with no month to go to is disabled, and drawn so.
    const others = [...canvasElement.querySelectorAll('.dd-spend-bar button:not([disabled])')];
    await expect(others.length).toBeGreaterThan(5);
    for (const button of others) await expect(look(button)).toEqual(filter);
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
      const row = [...list().querySelectorAll('tbody tr')].find((tr) => tr.querySelector('.dd-spend-label')?.textContent === name)!;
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

/** The report's commands are in the accent, and Budget order, once chosen, is told by a fill and not by colour alone. */
export const CommandsSayPress: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    await expect(notIn(canvasElement, '--d-accent', ['.dd-sort', '.dd-rows-control button', '.dd-filter-menu', '.dd-bar-button:not([data-disabled])', '.dd-spend-exclude'])).toEqual([]);
    const order = within(canvasElement).getByRole('button', { name: 'Budget order' });
    const fill = () => getComputedStyle(order).backgroundColor;
    await expect(order).toHaveAttribute('aria-pressed', 'false');
    const rest = fill();
    await userEvent.click(order);
    await waitFor(() => expect(order).toHaveAttribute('aria-pressed', 'true'));
    await expect(fill()).not.toBe(rest);
  },
};

/** The bar's buttons are one kind: the months, its arrows (also the one that can go no further), the filters and Export. */
const barMatches: Story['play'] = async ({ canvasElement }) => {
  await spending(canvasElement);
  const buttons = [...canvasElement.querySelectorAll('.dd-spend-bar :is(.dd-bar-button, .dd-filter-menu)')];
  await expect(buttons.length).toBeGreaterThan(4);
  const looks = buttons.map((b) => {
    const { backgroundColor, borderColor, boxShadow, fontWeight, height } = getComputedStyle(b);
    return JSON.stringify({ backgroundColor, borderColor, boxShadow, fontWeight, height });
  });
  await expect([...new Set(looks)]).toHaveLength(1);
};
export const BarButtonsMatch: Story = { render: desktopAt({ hash: '#/reports' }), play: barMatches };
export const BarButtonsMatchDark: Story = { ...BarButtonsMatch, globals: { theme: 'dark' } };

/** The title bar's line over the tabs and the one under them are the same. */
export const LinesOverAndUnderTheTabsMatch: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    const line = (s: string) => {
      const { borderBottomWidth, borderBottomColor } = getComputedStyle(canvasElement.querySelector(s) as Element);
      return `${borderBottomWidth} ${borderBottomColor}`;
    };
    await expect(line('.dd-titlebar')).toBe(line('.dd-reports-head'));
  },
};

/** With every row excluded, the list still holds them all, so any can come back. */
export const AllExcluded: Story = {
  render: desktopAt({ hash: '#/reports' }),
  play: async ({ canvasElement }) => {
    await spending(canvasElement);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Groups' }));
    const next = () => canvasElement.querySelector<HTMLElement>('.dd-spend-table tbody tr[aria-selected] .dd-spend-exclude');
    await waitFor(() => expect(canvasElement.querySelector('.dd-sort')).toHaveTextContent('Groups'));
    const count = canvasElement.querySelectorAll('.dd-spend-table tbody tr[data-flip]').length;
    for (let button = next(); button; button = next()) {
      const out = canvasElement.querySelectorAll('.dd-spend-out').length;
      await userEvent.click(button);
      await waitFor(() => expect(canvasElement.querySelectorAll('.dd-spend-out').length).toBe(out + 1));
    }
    await expect(canvasElement.querySelectorAll('.dd-spend-out').length).toBe(count);
  },
};
