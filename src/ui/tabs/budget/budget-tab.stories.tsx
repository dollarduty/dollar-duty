// The Budget tab over the demo budget, as the app draws it: a month swipes to the next, a category's budgeted amount
// changes on the app's number pad, a category's money moves to another, and a pull down past the top syncs.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { overscroll, settled, swipe } from '../../fixtures/gestures';
import { SYNC_STATES } from '../../fixtures/demo';
import { CHANGES, changedLoader } from '../../fixtures/changes';
import { GENERATED } from '../../fixtures/generated';
import { adversarialLoader, demoLoader, emptyLoader, type Loaded, firstReadLoader, firstReadOutlineLoader, loadingLoader, onBudget, reopeningLoader, statusLoader } from '../../fixtures/screen';
import { SETS } from '../../fixtures/adversarial';
import { expectFiguresWhole, expectLabelsWhole, expectSignsOnTheLeft } from '../../fixtures/money-checks';
import { BudgetTab } from './budget-tab';

const meta = {
  title: 'Screens/Budget',
  component: BudgetTab,
  ...onBudget(demoLoader),
} satisfies Meta;
export default meta;
// The stories draw from their loaders (render), not from args, so no story names every prop of `component`.
type Story = StoryObj;

/** The month a person can touch: the pager's middle page; the months either side are inert. */
const page = (root: HTMLElement) => {
  const p = root.querySelector<HTMLElement>('.budget-page:not([inert])');
  if (!p) throw new Error('no month on show');
  return p;
};
const shownMonth = (root: HTMLElement) => root.querySelector('.budget-pager')?.getAttribute('data-month');
/** A row's category name without the emoji the demo budget puts before it ("🛒 Groceries" is Groceries). */
const nameOf = (r: HTMLElement) => r.querySelector('.cat-name')?.textContent?.trim().replace(/^[^\p{L}\p{N}]+/u, '');
const rowOf = (root: HTMLElement, name: string) => {
  const row = [...page(root).querySelectorAll<HTMLElement>('.cat-row')].find((r) => nameOf(r) === name);
  if (!row) throw new Error(`no row ${name}`);
  return row;
};
const toast = (root: HTMLElement) => waitFor(() => expect(root.querySelector('.toast')).not.toBeNull()).then(() => root.querySelector('.toast') as HTMLElement);

export const ThisMonth: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(within(page(canvasElement)).getByText('Available to Budget')).toBeVisible();
    // The same word as the desktop's column: "Available", never "Balance".
    const labels = [...page(canvasElement).querySelectorAll('.cat-group .col-label')].map((l) => l.textContent);
    await expect(labels.length).toBeGreaterThan(0);
    await expect(new Set(labels)).toEqual(new Set(['Budgeted', 'Available']));
  },
};

/**
 * The month and the budget's name are centred on the buttons beside them and end with the bar, off the search field
 * pinned below it; pressed, the month's capsule stays off the filter button on the narrowest phone that centres it.
 */
export const MonthInTheBar: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const box = (selector: string) => {
      const el = canvasElement.querySelector(selector);
      if (!el) throw new Error(`no ${selector}`);
      return el.getBoundingClientRect();
    };
    const [bar, edit, name, caption] = ['.budget-bar', '.budget-bar [aria-label="Edit"]', '.month-name', '.bar-caption'].map(box);
    await expect(caption.bottom).toBeLessThanOrEqual(bar.bottom);
    await expect(Math.abs((name.top + caption.bottom) / 2 - (edit.top + edit.bottom) / 2)).toBeLessThanOrEqual(1);

    // Balanced by eye: the line under it is centred between the month's words alone and the words with their chevron.
    const words = document.createRange();
    words.selectNode((canvasElement.querySelector('.month-name') as HTMLElement).firstChild as Node);
    const [text, chevron] = [words.getBoundingClientRect(), box('.month-name svg')];
    const under = (caption.left + caption.right) / 2;
    await expect((text.left + text.right) / 2).toBeLessThan(under - 1);
    await expect((text.left + chevron.right) / 2).toBeGreaterThan(under + 1);

    const picker = canvasElement.querySelector('.month-picker') as HTMLElement;
    const at = picker.getBoundingClientRect();
    const capsule = at.left + Number.parseFloat(getComputedStyle(picker, '::before').left);
    const middle = (at.left + at.right) / 2;
    // The month stays on the bar's centre and the filter button on its left, so 360px has 15px less between them than 390px.
    const narrower = (window.innerWidth - 360) / 2;
    const pressed = middle - (middle - capsule) * 1.06 - narrower;
    await expect(pressed).toBeGreaterThanOrEqual(box('.appbar-leading').right);
  },
};

/** The bar's buttons are one size, have a thin edge inside them and cast nothing on the page; so does a sheet's Back. */
export const BarButtonsAreFlat: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const buttons = [...canvasElement.querySelectorAll('.budget-bar .ios-bar-button')];
    await expect(buttons.length).toBeGreaterThanOrEqual(3);
    // Each shadow of a computed list ends in its spread, then "inset" when it is drawn inside.
    const flat = /^(?:(?!, rgb).)* inset$/;
    for (const b of buttons) await expect(getComputedStyle(b).boxShadow).toMatch(flat);
    await expect(new Set(buttons.map((b) => b.getBoundingClientRect().width)).size).toBe(1);
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Edit' }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click((await body.findAllByRole('button', { name: /^Details for/ }))[0]);
    const back = canvasElement.ownerDocument.querySelector('ios-nav-stack')?.shadowRoot?.querySelector('.back') as HTMLElement;
    await waitFor(() => expect(back.getClientRects().length).toBe(1));
    await expect(getComputedStyle(back).boxShadow).toMatch(flat);
  },
};

/**
 * Scrolled, the search field keeps its top under the bar and fades and shrinks away there instead of sliding up into
 * the bar or drifting down; once gone it no longer takes a tap.
 */
export const SearchStaysPutAsItFades: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const scroller = await swipeReady(canvasElement);
    const search = scroller.querySelector<HTMLElement>('.budget-search');
    if (!search) throw new Error('no search field');
    const atRest = search.getBoundingClientRect();
    const scrollTo = async (top: number) => {
      scroller.scrollTop = top;
      await settled();
      await settled();
    };
    await scrollTo(20);
    const fading = getComputedStyle(search);
    await expect(Number(fading.opacity)).toBeGreaterThan(0);
    await expect(Number(fading.opacity)).toBeLessThan(1);
    // Its top stays put: it shrinks and fades from there rather than moving up into the bar or down away from it.
    await expect(Math.abs(search.getBoundingClientRect().top - atRest.top)).toBeLessThanOrEqual(1);
    await scrollTo(60);
    const gone = getComputedStyle(search);
    await expect(gone.opacity).toBe('0');
    await expect(gone.visibility).toBe('hidden');
    await expect(Math.abs(search.getBoundingClientRect().top - atRest.top)).toBeLessThanOrEqual(1);
    const under = canvasElement.ownerDocument.elementFromPoint(atRest.left + atRest.width / 2, (atRest.top + atRest.bottom) / 2);
    await expect(search.contains(under)).toBe(false);
    await scrollTo(0);
    // At the top the pull-to-refresh hold first stands in for the field, then hands the original back.
    await waitFor(() => expect(search.style.opacity).toBe(''));
    await expect(getComputedStyle(search).opacity).toBe('1');
    await expect(Math.abs(search.getBoundingClientRect().top - atRest.top)).toBeLessThanOrEqual(1);
  },
};

/** The Available to Budget sheet's group columns say what the list's do. */
export const AssignSheetWords: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await userEvent.click(within(page(canvasElement)).getByRole('button', { name: /Available to Budget/ }));
    const body = canvasElement.ownerDocument.body;
    await waitFor(() => expect(body.querySelector('.assign-cap')).not.toBeNull());
    const caps = [...body.querySelectorAll('.assign-cap')].map((c) => c.textContent);
    await expect(new Set(caps)).toEqual(new Set(['Budgeted', 'Available']));
  },
};

/**
 * The live list's scroller, once the month swipe can take a touch: not the inert stand-in drawn while the budget is read,
 * and with no page turn still settling (swipe-pages.ts ignores a touch while a turn commits). Under load these come late.
 */
const swipeReady = (root: HTMLElement) =>
  waitFor(() => {
    const scroller = root.querySelector<HTMLElement>('.tab-scroller:not(.figures-pending)');
    const pager = scroller?.querySelector<HTMLElement>('.budget-pager');
    if (!scroller || !pager || scroller.closest('[inert]')) throw new Error('the list is not live yet');
    if (pager.style.transform !== '' || pager.getAnimations().length > 0) throw new Error('a page turn is still settling');
    return scroller;
  });

export const MonthSwipe: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    let scroller = await swipeReady(canvasElement);
    const before = shownMonth(canvasElement);
    // A drag past half the width to the right turns back a month.
    await swipe(scroller, scroller.clientWidth * 0.6);
    await waitFor(() => expect(shownMonth(canvasElement)).not.toBe(before));
    const back = shownMonth(canvasElement);
    await expect(back && before && back < before).toBe(true);
    // And to the left, forward again, once the first turn has settled.
    scroller = await swipeReady(canvasElement);
    await swipe(scroller, -scroller.clientWidth * 0.6);
    await waitFor(() => expect(shownMonth(canvasElement)).toBe(before));
  },
};

export const BudgetKeypad: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await userEvent.click(rowOf(canvasElement, 'Groceries'));
    const pad = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: /^Budget for .*Groceries$/ });
    const keys = within(canvasElement.ownerDocument.body);
    // Fills from the right, as a till does: 1 2 3 4 5 is 123.45.
    for (const k of '12345') await userEvent.click(keys.getByRole('button', { name: k }));
    await expect(rowOf(canvasElement, 'Groceries').querySelector('.edit-value')).toHaveTextContent('123.45');
    await userEvent.click(within(pad.closest('.keypad') ?? pad).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(rowOf(canvasElement, 'Groceries').querySelector('.cat-budgeted')).toHaveTextContent('$123.45'));
    // Budgeting is quiet (words/receipt.ts QUIET): the figure is the answer, with no toast.
    await expect(canvasElement.querySelector('.toast')).toBeNull();
    // And the pad is put away.
    await waitFor(() => expect([...canvasElement.ownerDocument.querySelectorAll('.keypad-fill')].filter((f) => f.getClientRects().length > 0)).toEqual([]));
  },
};

export const MoveMoney: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const body = within(canvasElement.ownerDocument.body);
    // The first category with money in it: the slider starts at 0, and dragged to its end moves all of it.
    const from = [...page(canvasElement).querySelectorAll<HTMLElement>('.cat-row')].find((r) => r.querySelector('.avail.pos'));
    const name = from && nameOf(from);
    if (!from || !name) throw new Error('no category with money');
    await userEvent.click(within(from.closest('.cat-swipe') as HTMLElement).getByText('Move Money'));
    await body.findByText('Move From');
    // The list is open from the start.
    const picker = await body.findByRole('dialog', { name: 'Move to' });
    await userEvent.click(within(picker).getAllByRole('button').find((b) => /Groceries/.test(b.textContent ?? '')) as HTMLElement);
    const slider = await body.findByRole<HTMLInputElement>('slider', { name: /^Amount for/ });
    await expect(slider.value).toBe('0');
    await expect(body.getByRole('button', { name: 'Done' })).toBeDisabled();
    fireEvent.input(slider, { target: { value: slider.max } });
    await userEvent.click(body.getByRole('button', { name: 'Done' }));
    await expect(await toast(canvasElement)).toHaveTextContent('Money moved');
    await waitFor(() => expect(rowOf(canvasElement, name).querySelector('.cat-avail')).toHaveTextContent(/^\$0\.00$/));
  },
};

/**
 * The Cover bar under Available to Budget: the month's overspent categories open its list, and picking one opens Move
 * Money covering it; paying from Ready to Assign clears it and the count drops.
 */
export const CoverOverspending: Story = {
  ...onBudget(adversarialLoader(SETS.overspent)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const body = within(canvasElement.ownerDocument.body);
    const bar = page(canvasElement).querySelector<HTMLElement>('.cover-bar');
    if (!bar) throw new Error('no cover bar');
    await expect(bar.querySelector('.cover-count')).toHaveTextContent('2');
    await userEvent.click(bar);
    await waitFor(() => expect(canvasElement.ownerDocument.querySelector('.cover-sheet')).not.toBeNull());
    const row = canvasElement.ownerDocument.querySelector<HTMLElement>('.cover-row');
    if (!row) throw new Error('no overspent row');
    const name = row.querySelector('.ios-row-label')?.textContent?.trim().replace(/^[^\p{L}\p{N}]+/u, '') ?? '';
    await userEvent.click(row);
    await waitFor(() => expect(canvasElement.ownerDocument.querySelector('.move-hero-title')).toHaveTextContent('Cover Overspending In'));
    const picker = await body.findByRole('dialog', { name: 'Take from' });
    await userEvent.click(picker.querySelector<HTMLElement>('.ios-row') as HTMLElement);
    await userEvent.click(within(canvasElement.ownerDocument.body).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(page(canvasElement).querySelector('.cover-count')).toHaveTextContent('1'));
    await expect(rowOf(canvasElement, name).querySelector('.cat-avail')).toHaveTextContent(/^\$0\.00$/);
  },
};

export const PullToRefresh: Story = {
  play: async ({ canvasElement, loaded }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const { budgets } = loaded.app as Loaded;
    let syncs = 0;
    const stop = budgets.watch(() => {
      if (budgets.opened().view().status.kind === 'syncing') syncs++;
    });
    const scroller = canvasElement.querySelector('.tab-scroller') as HTMLElement;
    await overscroll(scroller, 90);
    await waitFor(() => expect(syncs).toBeGreaterThan(0));
    await waitFor(() => expect(scroller).not.toHaveClass('refreshing'));
    stop();
  },
};

/** Every adversarial case at once: overspent pills, the widest amounts, a cent, long names. */
export const Adversarial: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent, SETS.longNames)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(page(canvasElement).querySelector('.avail.neg')).not.toBeNull();
  },
};

export const KuwaitiDinar: Story = {
  ...onBudget(adversarialLoader(SETS.kwd)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(page(canvasElement).querySelector('.atb-amount')?.textContent).toMatch(/\d\.\d{3}\b/);
  },
};

export const Empty: Story = {
  ...onBudget(emptyLoader),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(within(page(canvasElement)).getByText('Available to Budget')).toBeVisible();
  },
};

/** A sync problem the person must act on is a banner, and is announced as one (UI-04). */
export const NotSaved: Story = {
  ...onBudget(statusLoader(SYNC_STATES.notSaved)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(await within(canvasElement).findByRole('alert')).toHaveClass('banner');
  },
};

/**
 * The sync line under the month is told to a screen reader when it appears: it comes into a status region that was there
 * before it (UI-03).
 */
export const SyncRegionWaits: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const region = canvasElement.querySelector('.bar-caption');
    await expect(region).toHaveAttribute('role', 'status');
    await expect(region?.querySelector('.sync-status')).toBeNull();
  },
};

export const Offline: Story = {
  ...onBudget(statusLoader(SYNC_STATES.offline)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const caption = canvasElement.querySelector('.bar-caption');
    await expect(within(canvasElement).getAllByRole('status')).toContain(caption);
    await expect(caption).toHaveTextContent(/Offline/);
    // The line is plain text: tapping it opens no dialog, and a drag down syncs.
    const line = caption?.querySelector<HTMLElement>('.sync-status');
    if (!line) throw new Error('no sync line');
    await expect(line.tagName).toBe('SPAN');
    await userEvent.click(line);
    await settled();
    await expect(within(canvasElement.ownerDocument.body).queryByRole('dialog')).toBeNull();
  },
};

/** The keyboard path through a popover: focus moves into it, Tab stays in it, Escape closes it and focus goes back (UI-05). */
async function keyboardThrough(root: HTMLElement, trigger: HTMLElement, name: RegExp) {
  trigger.focus();
  await userEvent.keyboard('{Enter}');
  const dialog = await within(root.ownerDocument.body).findByRole('dialog', { name });
  await waitFor(() => expect(dialog.contains(root.ownerDocument.activeElement)).toBe(true));
  for (let i = 0; i < 20; i++) {
    await userEvent.tab();
    await expect(dialog.contains(root.ownerDocument.activeElement)).toBe(true);
  }
  await userEvent.tab({ shift: true });
  await expect(dialog.contains(root.ownerDocument.activeElement)).toBe(true);
  await settled();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(within(root.ownerDocument.body).queryByRole('dialog', { name })).toBeNull());
  await expect(root.ownerDocument.activeElement).toBe(trigger);
}

export const MonthPopoverKeyboard: Story = {
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const picker = within(canvasElement).getByRole('button', { name: /change month/ });
    await keyboardThrough(canvasElement, picker, /Choose a month/);
  },
};

/** Right to left: overspent categories and an overbudgeted month, each minus sign still before its digits (UI-30). */
export const RightToLeft: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.overbudget)),
  globals: { dir: 'rtl' },
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await expect(await expectSignsOnTheLeft(page(canvasElement))).toBeGreaterThan(1);
    // The Overbudgeted pill's arrow and a group's chevron point along the line, here to the left.
    const icons = [page(canvasElement).querySelector('.atb-arrow'), page(canvasElement).querySelector('.cat-group .chevron')];
    await expect(icons.map((i) => i && getComputedStyle(i).scale)).toEqual(['-1 1', '-1 1']);
  },
};

/** The largest text size, AX5, with overspent categories and an overbudgeted month: every figure whole (UI-28). */
export const LargestText: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.overbudget)),
  globals: { typeSize: '3.1' },
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await expect(await expectFiguresWhole(page(canvasElement))).toBeGreaterThan(10);
    // The column labels too: a header that says "ʒeted" leaves its figures unnamed.
    await expect(await expectLabelsWhole(page(canvasElement), '.col-label')).toBeGreaterThan(1);
  },
};

/** AX5 on the smallest iPhone, with the widest figures the budget takes: every figure still whole (UI-28). */
export const LargestTextSmallPhone: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.huge, SETS.cent)),
  globals: { typeSize: '3.1', viewport: { value: 'iphoneSE', isRotated: false } },
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await expect(await expectFiguresWhole(page(canvasElement))).toBeGreaterThan(10);
    // The column labels too: a header that says "ʒeted" leaves its figures unnamed.
    await expect(await expectLabelsWhole(page(canvasElement), '.col-label')).toBeGreaterThan(1);
  },
};

/** Increase Contrast (the toolbar's Contrast item): the overspent and overbudgeted month on contrast.css's tokens, light and dark under axe. */
export const IncreaseContrast: Story = {
  ...onBudget(adversarialLoader(SETS.overspent, SETS.overbudget)),
  globals: { contrast: 'more' },
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const root = canvasElement.ownerDocument.documentElement;
    // The block applies: Increase Contrast's deeper red, not the standard one. Both are made from the palette
    // (npm run theme), so the standard one is read from the page's own :root rule rather than written here.
    const rules = [...root.ownerDocument.styleSheets].flatMap((sheet) => {
      try {
        return [...sheet.cssRules];
      } catch {
        return [];
      }
    });
    const standard = rules
      .find((r): r is CSSStyleRule => r instanceof CSSStyleRule && r.selectorText === ':root' && r.style.getPropertyValue('--ios-red') !== '')
      ?.style.getPropertyValue('--ios-red')
      .trim();
    await expect(standard).toMatch(/^#[0-9a-f]{6}$/);
    await expect(getComputedStyle(root).getPropertyValue('--ios-red').trim()).not.toBe(standard);
    await expect(page(canvasElement).querySelector('.avail.neg')).not.toBeNull();
  },
};

/**
 * The first open of a budget on this phone, before its read has begun: this month in the bar, grey rows, and the read's
 * steps at "Reach Dropbox". No figure, nothing to edit. Nothing of the budget is known yet, its months included
 * (fixtures/demo.ts withLoading), so the month is the phone's own.
 */
export const Loading: Story = {
  ...onBudget(loadingLoader),
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'Opening your budget' });
    await expect(within(card).getByText('Reach Dropbox').closest('li')).toHaveAttribute('aria-current', 'step');
    await expect(within(card).getByRole('status')).toHaveTextContent('The first time takes longer');
    await expect(canvasElement.querySelector('.money')).toBeNull();
    await expect(within(canvasElement).getByRole('button', { name: 'Edit' })).toBeDisabled();
    await expect(canvasElement.querySelector('.add-fab')).toBeNull();
  },
};

/**
 * A first read partway through its diffs: the full file read, and how many of the diffs after it are in. The budget's
 * own groups and categories, from the full file, stand behind the card, with a bar for each figure.
 */
export const FirstReadPartway: Story = {
  ...onBudget(firstReadOutlineLoader(212, 1299)),
  parameters: { moneyAudit: false },
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'Opening your budget' });
    await expect(within(card).getByText('Read the budget').closest('li')).toHaveClass('done');
    await expect(within(card).getByText('Download changes').closest('li')).toHaveTextContent('212 of 1,299');
    await expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '36');
    const list = canvasElement.querySelector('.first-open-outline');
    await expect(list).not.toBeNull();
    await expect(list).toHaveAttribute('inert');
    await expect(canvasElement.querySelector('.first-open-list')).toBeNull();
    await expect(within(canvasElement).getByRole('button', { name: 'Edit' })).toBeDisabled();
    await expect(within(canvasElement).getByRole('button', { name: 'Views' })).toBeDisabled();
  },
};

/** The same read before its full file is in: no names known yet, so grey rows of the list's shape. */
export const FirstReadStarting: Story = {
  ...onBudget(firstReadLoader({ kind: 'syncing', problem: null, lastSync: null, progress: { step: 'read' } })),
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'Opening your budget' });
    await expect(within(card).getByText('Read the budget').closest('li')).toHaveAttribute('aria-current', 'step');
    await expect(canvasElement.querySelector('.first-open-list')).not.toBeNull();
    await expect(canvasElement.querySelector('.first-open-outline')).toBeNull();
  },
};

/** A first read Dropbox can't be reached for: it says so, with Try Again, where the steps stopped. */
export const FirstReadOffline: Story = {
  ...onBudget(firstReadLoader(SYNC_STATES.offline)),
  play: async ({ canvasElement }) => {
    const card = await within(canvasElement).findByRole('region', { name: 'Opening your budget' });
    await expect(within(card).getByRole('alert')).toHaveTextContent('Can’t reach Dropbox');
    await expect(within(card).getByRole('button', { name: 'Try Again' })).toBeVisible();
    await expect(within(card).getByText('Reach Dropbox').closest('li')).toHaveClass('stopped');
  },
};

/**
 * Opened again: the month this phone showed last, its groups and names, with a bar in place of every figure until the
 * budget is read. No figure of the kept copy is in the page, and nothing in it can be tapped.
 */
export const Reopening: Story = {
  ...onBudget(reopeningLoader),
  // No figure is drawn to read back against the engine: the play checks there is none.
  parameters: { moneyAudit: false },
  play: async ({ canvasElement }) => {
    const list = await waitFor(() => {
      const el = canvasElement.querySelector<HTMLElement>('.figures-pending');
      if (!el) throw new Error('no pending list');
      return el;
    });
    await expect(within(list).getAllByText('Available').length).toBeGreaterThan(0);
    await expect(list.querySelectorAll('.cat-row').length).toBeGreaterThan(3);
    await expect(list.hasAttribute('inert')).toBe(true);
    // Hide Amounts' bullets only: no digit of a kept figure anywhere in the list.
    for (const m of list.querySelectorAll('.money')) await expect(m.textContent).not.toMatch(/\d/);
    await expect(canvasElement.querySelector('.pending-said[role="status"]')).toHaveTextContent('Loading your budget…');
  },
};

/** A sync Dropbox refused because the file was already there: a banner says so, and the month still shows. */
export const Conflict: Story = {
  ...onBudget(statusLoader(SYNC_STATES.conflict)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent(/already there.*saved on this device/);
  },
};

/** A sync that failed outright once the budget is open: a banner, and the month still shows. */
export const SyncFailed: Story = {
  ...onBudget(statusLoader(SYNC_STATES.failed)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await expect(await within(canvasElement).findByRole('alert')).toHaveTextContent('Failed to fetch');
  },
};

/** A credit card added owing money: desktop's Pre-YNAB Debt group, with a category named for the card. */
export const CreditCardDebt: Story = {
  ...onBudget(changedLoader(CHANGES.creditCard)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    const titles = [...page(canvasElement).querySelectorAll('.cat-group-title')].map((t) => t.textContent);
    await expect(titles).toContain('Pre-YNAB Debt');
    await expect(rowOf(canvasElement, 'Visa Platinum')).toBeVisible();
  },
};

/** Edit: the categories' own sheet, to rename, reorder, hide and add them. */
export const EditCategories: Story = {
  ...onBudget(changedLoader(CHANGES.creditCard)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Edit' }));
    const body = within(canvasElement.ownerDocument.body);
    await waitFor(() => expect(canvasElement.ownerDocument.body.querySelector('.el-group[data-debt="1"]')).not.toBeNull());
    await expect(body.getAllByText('Pre-YNAB Debt').length).toBeGreaterThan(0);
  },
};

/**
 * Budgets fast-check makes (fixtures/generated.ts), each read back by the money audit (.storybook/preview.tsx): every
 * figure the engine's, every group the sum of its rows.
 */
const generated = (set: keyof typeof GENERATED): Story => ({
  ...onBudget(adversarialLoader(GENERATED[set])),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    await expect(page(canvasElement).querySelectorAll('.cat-row').length).toBeGreaterThan(0);
  },
});
export const GeneratedLimits = generated('limits');
export const GeneratedHalfCents = generated('halfCents');
export const GeneratedLongNames = generated('longNames');
export const GeneratedManyCategories = generated('manyCategories');

/**
 * The foot of the list: the hidden categories are a quiet line, opened and shut in place, and nothing comes after it.
 */
export const HiddenAtTheFoot: Story = {
  ...onBudget(adversarialLoader(SETS.hidden)),
  play: async ({ canvasElement }) => {
    await waitFor(() => page(canvasElement));
    await settled();
    const line = page(canvasElement).querySelector('.cats-hidden button[aria-expanded]') as HTMLElement;
    await expect(line.textContent).toMatch(/^1 hidden category.*44\.75$/);
    // Its chevron and figures stand under the groups' own.
    const band = page(canvasElement).querySelector('.cats > section:not(.cats-hidden) .cat-group') as HTMLElement;
    for (const part of ['.chevron', '.col:not(.avail-col) .money', '.avail-col .money']) {
      const edge = (root: HTMLElement) => (root.querySelector(part) as Element).getBoundingClientRect().right;
      await expect(Math.abs(edge(line) - edge(band))).toBeLessThanOrEqual(1);
    }
    const rows = () => (page(canvasElement).querySelector('.cats-hidden .cat-rows') as HTMLElement).getBoundingClientRect().height;
    const [was, tall] = [line.getAttribute('aria-expanded'), rows()];
    await userEvent.click(line);
    await expect(line.getAttribute('aria-expanded')).not.toBe(was);
    await waitFor(() => expect(rows() > 0).toBe(tall === 0));
    await userEvent.click(line);
    await expect(line.getAttribute('aria-expanded')).toBe(was);

    // Nothing comes after it: the month's totals are in its summary, not a row of the list.
    await expect(page(canvasElement).querySelector('.cats > :last-child')).toBe(line.closest('.cats-hidden'));
  },
};
