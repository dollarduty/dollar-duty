// The desktop's Budget page, the real one, in every state the design loop looks at.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { desktopAt } from './host';
import { inkOf, notIn } from './ink';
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
export const TwoMonthsDark: Story = { ...STATES.overspent, render: desktopAt({ hash: '#/budget', months: 2 }), globals: { theme: 'dark' } };
export const Dark: Story = { ...STATES.overspent, globals: { theme: 'dark' } };
export const RightToLeft: Story = { ...STATES.overspent, globals: { dir: 'rtl' } };
export const RightToLeftDark: Story = { ...STATES.overspent, globals: { dir: 'rtl', theme: 'dark' } };
/** A 1440×900 window at 200% zoom: 720×450 CSS pixels. */
export const Zoom200: Story = { ...STATES.overspent, globals: { viewport: { value: 'zoom200', isRotated: false } } };
export const Laptop: Story = { globals: { viewport: { value: 'laptop', isRotated: false } } };
/** What you can press says so (2026-12-04, the Clear actions playground): in the title bar, the month strip, the corner
 *  over the names and the month card, every control that is on draws its words or its icon in the accent and shows the
 *  hand. The strip's months are places, not commands: quieter, their fill marking the shown ones, and they show the
 *  hand too. The arrow that folds every group is quiet, as each group's is. No still words wear the accent. */
export const BarControlsSayPress: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    await waitFor(() => expect(doc.querySelector('thead.dd-head .dd-month-tools')).not.toBeNull());
    const accent = inkOf(doc, '--d-accent');
    const CONTROLS = 'button, a[href], [role="button"], [role="link"], [role="tab"]';
    const CHOICES = '.dd-fold-all, .dd-strip-month, .dd-pick, .dd-atb, [aria-current], [aria-pressed="true"]';
    const ownWords = (el: Element) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    const glyphs = (el: Element) => [el, ...el.querySelectorAll('*')].filter((g) => g.tagName.toLowerCase() === 'svg' || ownWords(g));
    const name = (el: Element) => el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.className;
    const grey: string[] = [];
    const arrow: string[] = [];
    const still: string[] = [];
    for (const bar of doc.querySelectorAll('.dd-titlebar, thead.dd-head')) {
      for (const el of bar.querySelectorAll<HTMLElement>(`${CONTROLS}, .k-chip`)) {
        if (!el.getClientRects().length || el.matches(':disabled, [data-disabled], [aria-disabled="true"]')) continue;
        if (getComputedStyle(el).cursor !== 'pointer') arrow.push(name(el));
        if (!el.closest(CHOICES) && !glyphs(el).some((g) => getComputedStyle(g).color === accent)) grey.push(name(el));
      }
      for (const el of bar.querySelectorAll('*')) {
        if (el.closest(`${CONTROLS}, label, ${CHOICES}`) || !el.getClientRects().length) continue;
        if (ownWords(el) && getComputedStyle(el).color === accent) still.push(el.textContent?.trim() ?? '');
      }
    }
    await expect(grey, 'controls not in the accent').toEqual([]);
    await expect(arrow, 'controls without the hand').toEqual([]);
    await expect(still, 'still words in the accent').toEqual([]);
  },
};

/** The commands in a row are in the accent: a name's menu, an Assigned cell's menu. A group's fold arrow and the names are not. */
export const RowControlsSayPress: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector('[data-budgeted-menu]')).not.toBeNull());
    await expect(notIn(canvasElement, '--d-accent', ['.dd-name-btn', '[data-budgeted-menu]'])).toEqual([]);
    await expect(notIn(canvasElement, '--d-text-2', ['[data-group-row] button:is([aria-label^="Collapse "], [aria-label^="Expand "])'])).toEqual([]);
    const name = canvasElement.querySelector('[data-group-row] [data-name-row] > span[title]') as HTMLElement;
    await expect(getComputedStyle(name).color).not.toBe(inkOf(canvasElement.ownerDocument, '--d-accent'));
  },
};
export const RowControlsSayPressDark: Story = { ...RowControlsSayPress, globals: { theme: 'dark' } };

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

/** Available to Budget's lime box, opened, goes a deeper lime as a category's pill does (look.css --dd-pill-press), never
 *  greyed under a layer of its ink. */
export const AtbBoxDeepensAsAPill: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const box = await waitFor(() => {
      const b = doc.querySelector<HTMLButtonElement>('button.dd-atb-figure.pos');
      expect(b).not.toBeNull();
      return b as HTMLButtonElement;
    });
    const rest = getComputedStyle(box).backgroundColor;
    await userEvent.click(box);
    await waitFor(() => expect(box).toHaveAttribute('aria-expanded', 'true'));
    await expect(getComputedStyle(box).backgroundImage, 'no grey layer over the lime').toBe('none');
    await expect(getComputedStyle(box).backgroundColor, 'a deeper lime').not.toBe(rest);
    await expect(getComputedStyle(box).outlineStyle, 'no ring round it, as a pill has none').toBe('none');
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
    for (let r = groupRow.nextElementSibling; r instanceof HTMLTableRowElement && r.dataset.categoryRow; r = r.nextElementSibling) mine.push(r);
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

export const InspectorCreatesATarget: Story = {
  play: async ({ canvasElement }) => {
    const name = await waitFor(() => canvasElement.ownerDocument.querySelector<HTMLElement>('tr[data-category-row] .dd-name'));
    if (!name) throw new Error('no category row');
    await userEvent.click(name);
    const panel = await waitFor(() => {
      const aside = canvasElement.ownerDocument.querySelector<HTMLElement>('aside.dd-inspector');
      if (!aside) throw new Error('no inspector');
      return aside;
    });
    await userEvent.click(within(panel).getByRole('button', { name: 'Create target' }));
    await userEvent.type(within(panel).getByRole('textbox', { name: 'Amount' }), '150');
    await userEvent.click(within(panel).getByRole('button', { name: 'Save target' }));
    await waitFor(() => expect(within(panel).getByText(/^Set aside another .*150\.00 each month$/)).toBeVisible());
    await expect(name.closest('tr')).toHaveAttribute('data-selected');
  },
};
/** The inspector with a target, in right-to-left: the panel docks at the reading end, the start of the line. */
export const InspectorRightToLeft: Story = { ...InspectorCreatesATarget, globals: { dir: 'rtl' } };
export const InspectorDark: Story = { ...InspectorCreatesATarget, globals: { theme: 'dark' } };

/** The search grows out of its icon. Add group keeps its words beside it while the line has room for both, and is its +
 *  alone when it hasn't. */
export const SearchOpensBesideAddGroup: Story = {
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    const icon = await waitFor(() => within(canvasElement).getByRole('button', { name: 'Search categories' }));
    const line = icon.closest('.dd-corner-actions-line') as HTMLElement;
    const words = within(line).getByText('Add group');
    const whole = words.getBoundingClientRect().width;
    const end = icon.getBoundingClientRect().right;
    await userEvent.click(icon);
    const field = await waitFor(() => within(line).getByRole('searchbox', { name: 'Search categories' }));
    await waitFor(() => expect(doc.activeElement).toBe(field));
    const box = field.closest('.dd-corner-search') as HTMLElement;
    await expect(box.getAnimations().length + Number(getComputedStyle(box).animationName !== 'none'), 'it opens with a motion').toBeGreaterThan(0);
    await Promise.all(box.getAnimations().map((a) => a.finished));
    await expect(line.clientWidth, 'a line with room for both').toBeGreaterThan(380);
    await expect(words.getBoundingClientRect().width).toBe(whole);
    await expect(Math.abs(box.getBoundingClientRect().right - end), 'the end the icon had').toBeLessThanOrEqual(1);
    line.style.width = '350px';
    await waitFor(() => expect(words.getBoundingClientRect().width).toBeLessThanOrEqual(1));
    await expect(field.clientWidth, 'room to say what it searches').toBeGreaterThan(150);
    line.style.width = '';
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(within(line).queryByRole('searchbox')).toBeNull());
  },
};

/** The strip's months are a way to move, not what the page is about: a month not on show is in the
 *  quieter text ink, not the shown one's nor a command's accent (2026-12-24). */
export const MonthsNotShownStepBack: Story = {
  render: desktopAt({ hash: '#/budget', months: 2 }),
  globals: { theme: 'dark' },
  play: async ({ canvasElement }) => {
    const doc = canvasElement.ownerDocument;
    await waitFor(() => expect(doc.querySelector('.dd-strip-month[data-shown]')).not.toBeNull());
    const drawn = (el: Element) => getComputedStyle(el).color;
    const months = [...doc.querySelectorAll('.dd-strip-month:not([aria-current])')];
    const resting = months.filter((m) => !m.matches('[data-shown], [data-outside]'));
    const shown = months.filter((m) => m.matches('[data-shown]'));
    const quiet = inkOf(doc, '--d-text-2');
    await expect(quiet).not.toBe(inkOf(doc, '--d-accent'));
    await expect(resting.length, 'months not on show').toBeGreaterThan(0);
    await expect(shown.length, 'a shown month that is not today').toBeGreaterThan(0);
    for (const m of resting) await expect(drawn(m), m.textContent ?? '').toBe(quiet);
    for (const m of shown) await expect(drawn(m), m.textContent ?? '').not.toBe(quiet);
  },
};

/** The views menu keeps one place, at the end of the chips' line over the search icon, however many chips fit. */
export const ViewsMenuKeepsItsPlace: Story = {
  play: async ({ canvasElement }) => {
    const menu = await waitFor(() => within(canvasElement).getByRole('button', { name: 'Views menu' }));
    const search = within(canvasElement).getByRole('button', { name: 'Search categories' });
    const box = menu.closest('.dd-corner-box') as HTMLElement;
    const middle = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    };
    for (const width of ['', '300px']) {
      box.style.width = width;
      await waitFor(() => expect(Math.abs(middle(menu) - middle(search)), `over search, ${width || 'as it is'}`).toBeLessThanOrEqual(1));
    }
    box.style.width = '';
  },
};

/** The rows' switch is a segmented control: the chosen button a card on the tray, told from the others by its fill and
 *  not by colour alone, and the focus still shows on it (2026-12-27). */
const rowsSwitch: Story['play'] = async ({ canvasElement }) => {
  const group = await waitFor(() => within(canvasElement).getByRole('group', { name: 'Rows' }));
  const buttons = within(group).getAllByRole('button');
  const other = buttons.find((b) => b.getAttribute('aria-pressed') !== 'true') as HTMLElement;
  await userEvent.click(other);
  await waitFor(() => expect(other).toHaveAttribute('aria-pressed', 'true'));
  const fill = (e: Element) => getComputedStyle(e).backgroundColor;
  await expect(fill(group), 'a tray').not.toMatch(/, 0\)$/);
  await expect(fill(other), 'the chosen one, on the tray').not.toBe(fill(group));
  for (const b of buttons.filter((x) => x !== other)) {
    await expect(getComputedStyle(b).color, b.title).toBe(getComputedStyle(other).color);
    await expect(fill(b), b.title).not.toBe(fill(other));
  }
  other.blur();
  const rest = getComputedStyle(other).outlineColor;
  other.focus({ focusVisible: true } as FocusOptions);
  await expect(other).toHaveFocus();
  await expect(getComputedStyle(other).outlineColor, 'its focus ring').not.toBe(rest);
};
export const RowsSwitch: Story = { play: rowsSwitch };
export const RowsSwitchDark: Story = { globals: { theme: 'dark' }, play: rowsSwitch };

/** The budget's name, the first chip, Add group's + and the groups' chevrons start on one line down the near edge. */
export const NearEdgeLinesUp: Story = {
  play: async ({ canvasElement }) => {
    const starts = await waitFor(() =>
      ['.dd-budget-name .dd-budget-path', '.dd-corner-box .k-chip', '.dd-corner-actions-line svg', '.dd-names-head .dd-fold-all svg'].map((s) => {
        const e = canvasElement.querySelector(s);
        if (!e) throw new Error(`no ${s} yet`);
        return e.getBoundingClientRect().left;
      }),
    );
    // An icon's drawing starts a pixel or two inside its box.
    await expect(Math.max(...starts) - Math.min(...starts), starts.join(', ')).toBeLessThanOrEqual(3);
  },
};

/** A group's totals are drawn as its categories' figures are; its name alone is bolder. */
export const GroupTotalsMatchTheirCategories: Story = {
  play: async ({ canvasElement }) => {
    const figure = (row: string) =>
      waitFor(() => {
        const el = canvasElement.querySelector(`table.dd-budget tr.${row} > .num .money`);
        if (!el) throw new Error(`no figure in ${row} yet`);
        return getComputedStyle(el);
      });
    const group = await figure('dd-group');
    const category = await figure('dd-cat');
    await expect([group.fontSize, group.fontWeight]).toEqual([category.fontSize, category.fontWeight]);
    const name = canvasElement.querySelector('table.dd-budget tr.dd-group > .dd-name [data-name-row] > span')!;
    await expect(Number(getComputedStyle(name).fontWeight)).toBeGreaterThan(Number(group.fontWeight));
  },
};
