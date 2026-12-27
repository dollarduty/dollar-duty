// The money check every Budget, Accounts and Design story ends with (.storybook/preview.tsx afterEach): what the screen
// draws, read back against the engine's own numbers, so a screen that shows a figure the engine never made, leaves a row
// out, or adds a group up wrong fails `npm test` whatever its own play() checked. Stories only (test/architecture.test.ts).
import { expect } from 'storybook/test';
import type { BudgetView } from '../../engine/budget/session';
import { progress } from '../../engine/budget/plan';
import { roundAmount } from '../../engine/budget/model';
import {
  groupCategories,
  hiddenGroup,
  hiddenWords,
  UNCATEGORIZED_CATEGORY,
  visibleGroups,
} from '../tabs/budget/budget-view';
import { expectFiguresWhole, expectSignsOnTheLeft } from './money-checks';

/** The stories the audit runs on: the screens that show a budget's money. */
export const AUDITED = /^(Screens\/(Budget|Accounts)|Design\/)/;

/** The budget a story drew: the phone app's live one (so an edit its play() made counts), or a desktop mock's. */
export function viewOfStory(loaded: Record<string, unknown>): BudgetView | null {
  const app = loaded.app as { budgets?: { opened(): { view(): BudgetView } | null } } | undefined;
  const opened = app?.budgets?.opened();
  if (opened) return opened.view();
  const mock = loaded.mock as { view?: BudgetView } | undefined;
  return mock?.view ?? null;
}

/**
 * Every figure the engine has for the budget, as the screens may write it: each month's lines and each category's
 * cells, every group's and every account's sums, every transaction and split line. An outflow a register writes in
 * its own column without a sign is there too, but only for transactions, so a category or a balance drawn with its
 * sign flipped is still caught.
 */
export function engineFigures(view: BudgetView): Set<string> {
  const c = view.currency;
  const out = new Set<string>();
  const add = (n: number) => out.add(c.format(c.sign(n) === 0 ? 0 : roundAmount(n, c.digits)));
  /** As a summary line writes a part of a sum: "+₹5.00", "−₹5.00". */
  const signed = (n: number) => {
    add(n);
    if (c.sign(n) !== 0) out.add(`${n > 0 ? '+' : '\u2212'}${c.format(Math.abs(roundAmount(n, c.digits)))}`);
  };
  const groups = groupCategories(view.categories);
  for (const m of view.months) {
    for (const n of [m.notBudgetedLastMonth, m.availableToBudget, m.remaining, m.outflows, -m.outflows]) add(n);
    for (const n of [m.overspentLastMonth, -m.overspentLastMonth, m.income, m.budgeted, -m.budgeted]) signed(n);
    signed(m.notBudgetedLastMonth);
    // The inspector's "Left over from last month" with no category picked: the whole month's.
    add(m.remaining - m.budgeted - m.outflows);
    for (const v of Object.values(m.categories)) {
      for (const n of v.slice(0, 3) as number[]) add(n);
      // The inspector's "Left over from last month": what Available started the month with.
      add((v[2] as number) - (v[0] as number) - (v[1] as number));
      const p = progress(v, c);
      add(p.spent);
      add(p.of);
    }
    for (const n of Object.values(m.scheduled)) add(n);
    // New YNAB's targets (Inspector.tsx): each one's figures, and the month's totals of them.
    const targets = Object.values(m.targets ?? {});
    for (const t of targets)
      for (const n of [
        t.need,
        t.asks,
        t.underfunded,
        t.funded,
        t.left,
        ...(t.balance === undefined ? [] : [t.balance]),
      ])
        add(n);
    add(targets.reduce((n, t) => n + t.need, 0));
    add(targets.reduce((n, t) => n + t.asks, 0));
    add(targets.filter((t) => t.state === 'underfunded').reduce((n, t) => n + t.underfunded, 0));
    const rows = [
      ...visibleGroups(groups, m.categories, 'all', c),
      ...visibleGroups([[UNCATEGORIZED_CATEGORY.group, [UNCATEGORIZED_CATEGORY]]], m.categories, 'all', c),
      hiddenGroup(view.hiddenCategories, m.categories, 'all', c),
    ];
    for (const g of rows) if (g) for (const n of [g.budgeted, g.outflows, g.available]) add(n);
  }
  const sum = (
    pick: (a: BudgetView['accounts'][number]) => number,
    which: (a: BudgetView['accounts'][number]) => boolean,
  ) =>
    roundAmount(
      view.accounts.filter(which).reduce((s, a) => s + pick(a), 0),
      c.digits,
    );
  for (const which of [
    () => true,
    (a: { onBudget: boolean }) => a.onBudget,
    (a: { onBudget: boolean }) => !a.onBudget,
  ]) {
    for (const pick of [
      (a: { balance: number }) => a.balance,
      (a: { cleared: number }) => a.cleared,
      (a: { uncleared: number }) => a.uncleared,
    ])
      add(sum(pick, which));
  }
  for (const a of view.accounts) {
    for (const n of [a.balance, a.cleared, a.uncleared, a.reconciled]) add(n);
    for (const [, n] of a.toReconcile) add(n);
  }
  const transactions = [...view.activity, ...view.accounts.flatMap((a) => a.transactions)];
  for (const t of transactions) {
    for (const n of [t.amount, ...(t.lines ?? []).map((l) => l.amount)]) {
      signed(n);
      add(Math.abs(n));
    }
  }
  for (const s of view.scheduled) {
    signed(s.amount);
    add(Math.abs(s.amount));
  }
  return out;
}

/** The figures drawn under `root`, each `.money` element's text, that are on screen. */
function drawnFigures(root: HTMLElement): { el: HTMLElement; text: string }[] {
  return [...root.querySelectorAll<HTMLElement>('.money')]
    .filter((el) => el.getClientRects().length > 0 && !el.querySelector('.money') && !el.closest('[data-derived]'))
    .map((el) => {
      // A figure fitted to its column (kit/fit-text-box.tsx) may drop zero decimals to fit; its box carries the full one.
      const fitted = el.classList.contains('fit-text')
        ? el.parentElement?.getAttribute('aria-label')?.split(', ')[0]
        : null;
      // The transaction sheet's amount (sheets/entry/entry.tsx) has its currency sign in an element of its own before it.
      const symbol = el.parentElement?.classList.contains('big-amount')
        ? (el.parentElement.querySelector('.currency')?.textContent ?? '')
        : '';
      return { el, text: `${symbol}${fitted ?? el.textContent ?? ''}`.replace(/\s+/g, ' ').trim() };
    })
    .filter(({ text }) => /\d/.test(text));
}

/** Every figure drawn is one the engine made, written as the budget's currency writes it. */
export async function expectFiguresFromEngine(root: HTMLElement, view: BudgetView): Promise<number> {
  const known = engineFigures(view);
  const drawn = drawnFigures(root);
  const strangers = drawn
    .filter(({ text }) => !known.has(text))
    .map(({ el, text }) => `"${text}" in ${el.parentElement?.className || el.parentElement?.tagName}`);
  await expect(strangers).toEqual([]);
  return drawn.length;
}

/** The engine's identities hold for every month and account the story's budget has (CLAUDE.md: one wrong number). */
export async function expectEngineIdentities(view: BudgetView): Promise<void> {
  const c = view.currency;
  const wrong: string[] = [];
  const eq = (a: number, b: number) =>
    c.format(roundAmount(a, c.digits) || 0) === c.format(roundAmount(b, c.digits) || 0);
  for (const m of view.months) {
    // Available to Budget is the sum of its summary lines, as the assign sheet and the desktop's summary write them.
    const lines = m.notBudgetedLastMonth - m.overspentLastMonth + m.income - m.budgeted;
    if (!eq(lines, m.availableToBudget))
      wrong.push(`${m.month}: the summary lines add to ${lines}, Available to Budget is ${m.availableToBudget}`);
    const remaining = Object.values(m.categories).reduce((s, v) => s + v[2], 0);
    if (!eq(remaining, m.remaining))
      wrong.push(`${m.month}: the categories hold ${remaining}, Remaining is ${m.remaining}`);
  }
  for (const a of view.accounts) {
    if (!eq(a.cleared + a.uncleared, a.balance))
      wrong.push(`${a.name}: cleared ${a.cleared} + uncleared ${a.uncleared} is not working ${a.balance}`);
  }
  await expect(wrong).toEqual([]);
}

/** A drawn figure back to its number; the currency's own parse, sign kept. */
function read(text: string, view: BudgetView): number {
  const n = view.currency.parse(text.replace(/[^\d.,\-−]/g, '').replace('−', '-'));
  if (n === null) throw new Error(`"${text}" is not an amount`);
  return n;
}

/**
 * The phone's month on show: each open group has every row the engine has for it, and its header is the sum of its
 * rows. Under a filter, or with amounts hidden, there is nothing to count.
 */
async function expectPhoneMonth(root: HTMLElement, view: BudgetView): Promise<void> {
  const page = root.querySelector<HTMLElement>('.budget-page:not([inert])');
  const month = view.months.find((m) => m.month === root.querySelector('.budget-pager')?.getAttribute('data-month'));
  if (!page || !month) return;
  const c = view.currency;
  const engine = new Map(
    [
      ...visibleGroups([[UNCATEGORIZED_CATEGORY.group, [UNCATEGORIZED_CATEGORY]]], month.categories, 'all', c),
      ...visibleGroups(groupCategories(view.categories), month.categories, 'all', c),
      hiddenGroup(view.hiddenCategories, month.categories, 'all', c),
    ].flatMap((g) => (g ? [[g.group, g] as const] : [])),
  );
  // The hidden categories' header counts them where a group's gives its name.
  const hidden = engine.get('Hidden Categories');
  if (hidden) engine.set(hiddenWords(view.hiddenCategories.length), hidden);
  const wrong: string[] = [];
  for (const header of page.querySelectorAll<HTMLElement>('.cat-group')) {
    const name = header.querySelector('.cat-group-title')?.textContent ?? '';
    const g = engine.get(name);
    if (!g) {
      wrong.push(`the group "${name}" is drawn but the engine has no such group this month`);
      continue;
    }
    const figures = [...header.querySelectorAll('[role="img"]')].map((f) => f.getAttribute('aria-label') ?? '');
    if (figures.some((f) => !/\d/.test(f))) continue;
    const [budgeted, available] = figures;
    if (budgeted !== c.format(g.budgeted || 0) || available !== c.format(g.available || 0))
      wrong.push(
        `"${name}" says ${budgeted} / ${available}, the engine ${c.format(g.budgeted || 0)} / ${c.format(g.available || 0)}`,
      );
    if (header.getAttribute('aria-expanded') !== 'true') continue;
    const rows = [...(header.closest('section')?.querySelectorAll<HTMLElement>('.cat-row') ?? [])];
    const filtered = root.querySelector('[data-filter]:not([data-filter="all"])[aria-pressed="true"]');
    if (filtered) continue;
    const drawn = rows.map((r) => r.querySelector('.cat-name')?.textContent?.trim() ?? '');
    const expected = g.rows.map((r) => r.c.name);
    if (drawn.join('|') !== expected.join('|'))
      wrong.push(
        `"${name}" draws ${drawn.length} rows [${drawn.join(', ')}], the engine has ${expected.length} [${expected.join(', ')}]`,
      );
  }
  await expect(wrong).toEqual([]);
}

/** The desktop mock's month: every engine category is a row, and each group's figures are its rows' sum. */
async function expectDesktopMonth(root: HTMLElement, view: BudgetView): Promise<void> {
  const table = root.querySelector<HTMLTableElement>('.dm-table');
  if (!table?.querySelector('tr.group')) return;
  const wrong: string[] = [];
  let group: HTMLElement | null = null;
  let rows: HTMLElement[] = [];
  const close = () => {
    if (!group) return;
    for (const col of ['budgeted', 'activity', 'available']) {
      const cells = (tr: HTMLElement) =>
        [...tr.querySelectorAll(`[data-col="${col}"]`)].map((td) => read(td.textContent ?? '0', view));
      const head = cells(group);
      head.forEach((h, i) => {
        const sum = roundAmount(
          rows.reduce((s, r) => s + cells(r)[i], 0),
          view.currency.digits,
        );
        if (view.currency.format(sum || 0) !== view.currency.format(h || 0))
          wrong.push(`${group?.textContent?.trim().slice(0, 30)}: ${col} rows add to ${sum}, the group says ${h}`);
      });
    }
  };
  for (const tr of table.tBodies[0]?.rows ?? []) {
    if (tr.classList.contains('group')) {
      close();
      group = tr;
      rows = [];
    } else rows.push(tr);
  }
  close();
  await expect(wrong).toEqual([]);
}

/** A register's header: Cleared + Uncleared = Working, as drawn. A Selected Total is not a term. */
async function expectRegisterHead(root: HTMLElement, view: BudgetView): Promise<void> {
  const head = root.querySelector('.dd-balances');
  if (!head) return;
  const [cleared, uncleared, working] = [
    ...head.querySelectorAll('.fig:not(.reconciled):not(.selected) > strong.money'),
  ].map((el) => read(el.textContent ?? '', view));
  await expect(view.currency.format(roundAmount(cleared + uncleared, view.currency.digits) || 0)).toBe(
    view.currency.format(working || 0),
  );
}

/** A register's header on the phone: Cleared + Uncleared = Working, as drawn. Reconciled Balance comes first and is not a term. */
async function expectPhoneRegisterHead(root: HTMLElement, view: BudgetView): Promise<void> {
  const head = root.querySelector('.register-balance');
  if (!head) return;
  const working = head.querySelector('.total-amount .money')?.textContent ?? '';
  const [cleared, uncleared] = [...head.querySelectorAll('.balance-split .money')]
    .slice(-2)
    .map((el) => el.textContent ?? '');
  if (![working, cleared, uncleared].every((t) => /\d/.test(t))) return;
  const c = view.currency;
  await expect(c.format(roundAmount(read(cleared, view) + read(uncleared, view), c.digits) || 0)).toBe(
    c.format(read(working, view) || 0),
  );
}

/** The whole audit, for a story's afterEach. */
export async function auditMoney(root: HTMLElement, view: BudgetView): Promise<void> {
  await expectEngineIdentities(view);
  await expectFiguresFromEngine(root.ownerDocument.body, view);
  await expectPhoneMonth(root, view);
  await expectDesktopMonth(root, view);
  await expectRegisterHead(root, view);
  await expectPhoneRegisterHead(root, view);
  await expectSignsOnTheLeft(root.ownerDocument.body);
  await expectFiguresWhole(root.ownerDocument.body);
}
