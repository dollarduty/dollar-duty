// The desktop's Budget page, the real one, in every state the design loop looks at.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { STATES } from './states';

const meta = { title: 'Desktop/Budget', render: desktopAt({ hash: '#/budget' }), ...STATES.typical } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Typical: Story = {};
export const Empty: Story = { ...STATES.empty };
// Dense and LongNames are in budget-big.stories.tsx: the slowest two, in a file of their own so the test run plays
// them beside these.
/** ₹9,99,99,99,999.99 in and out, and a single paisa. */
// Figures wider than their columns end in "…": the columns' width comes from the window (model/budget-grid.ts figureWidth).
export const LargeAndNegative: Story = { ...STATES.large };
/** Overspent categories and an Overbudgeted month. */
export const Overspent: Story = { ...STATES.overspent };
export const ThreeMonths: Story = { render: desktopAt({ hash: '#/budget', months: 3 }) };
export const TwoMonthsDark: Story = {
  ...STATES.overspent,
  render: desktopAt({ hash: '#/budget', months: 2 }),
  globals: { theme: 'dark' },
};
export const Dark: Story = { ...STATES.overspent, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.overspent, globals: { dir: 'rtl' } };
export const RightToLeftDark: Story = { ...STATES.overspent, globals: { dir: 'rtl', theme: 'dark' } };
/** A 1440×900 window at 200% zoom: 720×450 CSS pixels. */
export const Zoom200: Story = { ...STATES.overspent, globals: { viewport: { value: 'zoom200', isRotated: false } } };
export const Laptop: Story = { globals: { viewport: { value: 'laptop', isRotated: false } } };

/** The month card's note and Quick Budget's icon say what
 *  it is at once, on hover: a native title took a second to show, and never showed to the keyboard. */
export const MonthToolsSayWhatTheyAre: Story = {
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const note = await waitFor(() => body.getAllByRole('button', { name: /^Add a note, / })[0]);
    await expect(note).not.toHaveAttribute('title');
    // A click, so the mouse is what's in use: react-aria shows a tip on hover only then.
    await userEvent.click(canvasElement.ownerDocument.body);
    const quick = body.getAllByRole('button', { name: /^Quick budget/ })[0];
    await expect(quick).not.toHaveAttribute('title');
    await userEvent.hover(quick);
    await waitFor(() => expect(body.getByRole('tooltip')).toHaveTextContent('Quick budget'), { timeout: 2000 });
  },
};

/** New YNAB's inspector (Inspector.tsx): a category's name opens it, and a target is made from its Target card. */
/** Some of a group's categories picked, its mixed checkbox clears them, as new YNAB's does; pressed again, it picks all. */
export const GroupBoxMixedClears: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const group = await waitFor(() => {
      const box = doc.querySelector<HTMLInputElement>('input.dd-pick[aria-label^="Select every category in "]');
      expect(box).not.toBeNull();
      return box as HTMLInputElement;
    });
    const label = group.getAttribute('aria-label') as string;
    const groupBox = () => doc.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`) as HTMLInputElement;
    const rows = () => [...doc.querySelectorAll<HTMLTableRowElement>('tr[data-category-row]')];
    // The group's first category rows follow its own row; pick two of them by their boxes.
    const groupRow = groupBox().closest('tr') as HTMLTableRowElement;
    const mine: HTMLTableRowElement[] = [];
    for (
      let r = groupRow.nextElementSibling;
      r instanceof HTMLTableRowElement && r.dataset.categoryRow;
      r = r.nextElementSibling
    )
      mine.push(r);
    expect(mine.length, 'a group with at least three categories').toBeGreaterThanOrEqual(3);
    for (const r of mine.slice(0, 2)) await userEvent.click(r.querySelector('input.dd-pick') as HTMLInputElement);
    await waitFor(() => expect(groupBox().indeterminate).toBe(true));
    await userEvent.click(groupBox());
    await waitFor(() => expect(rows().filter((r) => r.dataset.selected !== undefined)).toEqual([]));
    expect(groupBox().checked).toBe(false);
    expect(groupBox().indeterminate).toBe(false);
    await userEvent.click(groupBox());
    await waitFor(() => expect(groupBox().checked).toBe(true));
  },
};

const found = (root: ParentNode, selector: string) =>
  waitFor(() => {
    const el = root.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`no ${selector}`);
    return el;
  });
/** The background of an element given none, as the browser says it. */
function noFill(doc: Document): string {
  const bare = doc.body.appendChild(doc.createElement('i'));
  const fill = getComputedStyle(bare).backgroundColor;
  bare.remove();
  return fill;
}
/** What `read` says of a month's figure drawn with `tone` (pos, zero or neg), then drawn as it was. */
function toned<T>(figure: HTMLElement, tone: string, read: (el: HTMLElement) => T): T {
  const was = figure.className;
  figure.classList.remove('pos', 'zero', 'neg');
  figure.classList.add(tone);
  const said = read(figure);
  figure.className = was;
  return said;
}

/** The budget's name is where it is on every page: the budget's month strip does not move it. */
export const NameStaysPut: Story = {
  // It ends on Reports, whose sums the money audit does not know.
  parameters: { moneyAudit: false },
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const left = async () => (await found(doc, '.dd-titlebar .dd-budget-name')).getBoundingClientRect().left;
    await found(doc, '.dd-strip');
    const onBudget = await left();
    await userEvent.click(within(canvasElement).getByRole('link', { name: 'Reports' }));
    // The budget stays in the page, hidden, until Reports has loaded, which takes longer on a busy machine.
    await waitFor(() => expect(doc.querySelector('.dd-strip')).toBeNull(), { timeout: 10_000 });
    await expect(await left()).toBe(onBudget);
  },
};

/** The icons at the title bar's end stand the same small gap from each other, as the sidebar's rail does. */
export const TitleBarIconsStandApart: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    await found(doc, '.dd-titlebar .dd-months-btn');
    const boxes = [...doc.querySelectorAll('.dd-titlebar-end > button')]
      .map((el) => el.getBoundingClientRect())
      .filter((box) => box.width > 0)
      .sort((a, b) => a.left - b.left);
    const gaps = boxes.slice(1).map((box, i) => Math.round(box.left - boxes[i].right));
    await expect(boxes.length).toBeGreaterThanOrEqual(4);
    await expect(gaps[0]).toBeGreaterThan(0);
    await expect(new Set(gaps).size).toBe(1);
  },
};

/** As the months go by, every date is as wide as the next and a figure as tall whatever its sign, so nothing shifts; a
 *  month gone by keeps a box at rest; and Today stands clear of the next month's arrow. */
export const MonthCardsHoldStill: Story = {
  render: desktopAt({ hash: '#/budget', months: 3 }),
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const body = within(doc.body);
    await found(doc, '.dd-month-card[data-month] .dd-atb-figure');
    const next = body.getByRole('button', { name: 'Next month' }).getBoundingClientRect();
    const today = (await found(doc, '.dd-strip-today')).getBoundingClientRect();
    await expect(today.left - next.right).toBeGreaterThan(1);
    const widths = new Set<number>();
    for (let i = 0; i < 12; i++) {
      for (const date of doc.querySelectorAll('.dd-month-card[data-month] .dd-month-date'))
        widths.add(Math.round(date.getBoundingClientRect().width));
      await userEvent.click(body.getByRole('button', { name: 'Previous month' }));
    }
    await expect([...widths]).toHaveLength(1);
    const past = await found(doc, ".dd-month-head[data-tense='past'] .dd-atb-figure");
    const heights = ['pos', 'zero', 'neg'].map((tone) =>
      toned(past, tone, (el) => Math.round(el.getBoundingClientRect().height)),
    );
    await expect(new Set(heights).size).toBe(1);
    await expect(toned(past, 'pos', (el) => getComputedStyle(el).backgroundColor)).not.toBe(noFill(doc));
  },
};
export const MonthCardsHoldStillDark: Story = { ...MonthCardsHoldStill, globals: { theme: 'dark' } };

/** The inspector's ✕ is centred on its title and the line under it; and only an option that can be pressed has a bar. */
export const InspectorCloseAndBars: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    await userEvent.click(await found(doc, 'tr[data-category-row] .dd-name'));
    const panel = await found(doc, 'aside.dd-inspector');
    const middle = (el: Element) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2;
    const close = within(panel).getByRole('button', { name: 'Close inspector' });
    const titles = await found(panel, '.dd-panel-head > :first-child');
    await expect(Math.abs(middle(close) - middle(titles))).toBeLessThan(1.5);
    // The month's options: there whatever the category's history is.
    await userEvent.click(within(panel).getByRole('button', { name: 'All targets' }));
    const option = await found(panel, '.dd-insp-assign');
    const off = option.hasAttribute('data-disabled');
    const fill = (disabled: boolean) => {
      option.toggleAttribute('data-disabled', disabled);
      return getComputedStyle(option).backgroundColor;
    };
    const [pressable, unpressable] = [fill(false), fill(true)];
    fill(off);
    await expect(unpressable).toBe(noFill(doc));
    await expect(pressable).not.toBe(noFill(doc));
  },
};

export const InspectorCreatesATarget: Story = {
  play: async ({ canvasElement }) => {
    const name = await waitFor(() =>
      canvasElement.ownerDocument.querySelector<HTMLElement>('tr[data-category-row] .dd-name'),
    );
    if (!name) throw new Error('no category row');
    await userEvent.click(name);
    const panel = await waitFor(() => {
      const aside = canvasElement.ownerDocument.querySelector<HTMLElement>('aside.dd-inspector');
      if (!aside) throw new Error('no inspector');
      return aside;
    });
    await userEvent.click(within(panel).getByRole('button', { name: 'Create target' }));
    // Its switch is drawn as the rows' one over the names is: the same tray, the chosen one the same card on it.
    const drawn = (tray: Element | null) => {
      const chosen = tray?.querySelector('button[aria-pressed="true"]');
      if (!tray || !chosen) throw new Error('no switch');
      const [t, c] = [getComputedStyle(tray), getComputedStyle(chosen)];
      return [t.backgroundColor, t.borderRadius, c.backgroundColor, c.borderRadius, c.boxShadow, c.height];
    };
    await expect(drawn(within(panel).getByRole('group', { name: 'How often' }))).toEqual(
      drawn(canvasElement.ownerDocument.querySelector('.dd-names-head .dd-rows-control')),
    );
    const amount = within(panel).getByRole('textbox', { name: 'Amount' });
    // The field is always left to right, but its figure starts where the other fields' words do.
    if (panel.matches(':dir(rtl)')) await expect(getComputedStyle(amount).textAlign).toBe('right');
    await userEvent.type(amount, '150');
    await userEvent.click(within(panel).getByRole('button', { name: 'Save target' }));
    await waitFor(() => expect(within(panel).getByText(/^Set aside another .*150\.00 each month$/)).toBeVisible());
    await expect(name.closest('tr')).toHaveAttribute('data-selected');
  },
};
/** The inspector with a target, in right-to-left: the panel docks at the reading end, the start of the line. */
export const InspectorRightToLeft: Story = { ...InspectorCreatesATarget, globals: { dir: 'rtl' } };
export const InspectorDark: Story = { ...InspectorCreatesATarget, globals: { theme: 'dark' } };

/** Only each Activity figure opens its popup; the rest of its cell picks the row, as the Available cell does. */
export const ActivityFigureOnlyOpensItsOwn: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const row = (await found(doc, 'tr[data-category-row]')) as HTMLTableRowElement;
    const cell = row.querySelectorAll<HTMLElement>('td.num')[1];
    const link = await found(cell, 'a');
    await waitFor(() => expect(link.getBoundingClientRect().width).toBeGreaterThan(0));
    const cellBox = cell.getBoundingClientRect();
    const linkBox = link.getBoundingClientRect();
    const rtl = getComputedStyle(cell).direction === 'rtl';
    const x = rtl ? cellBox.right - cellBox.width * 0.25 : cellBox.left + cellBox.width * 0.25;
    const free = doc.elementFromPoint(x, cellBox.top + cellBox.height / 2);
    const above = doc.elementFromPoint(x, cellBox.top + 2);
    for (const at of [free, above]) {
      await expect(at).not.toBeNull();
      await expect(cell.contains(at)).toBe(true);
      await expect(link.contains(at)).toBe(false);
    }
    const onFigure = doc.elementFromPoint(linkBox.left + linkBox.width / 2, linkBox.top + linkBox.height / 2);
    await expect(onFigure).not.toBeNull();
    await expect(link.contains(onFigure)).toBe(true);
    await userEvent.click(free as Element);
    await expect(row).toHaveAttribute('data-selected');
    await expect(doc.querySelector('.dd-activity')).toBeNull();
  },
};
export const ActivityFigureOnlyOpensItsOwnRightToLeft: Story = {
  ...ActivityFigureOnlyOpensItsOwn,
  globals: { dir: 'rtl' },
};
