// Desktop's drill-down from a budget cell (BudgetTransactionSummaryTooltip, "Click to see transactions"): a category's
// transactions in one month, as the budget's math counted them (OpenBudget.activity), so they add up to the Activity figure:
// a split shows only its lines here, and on new YNAB's rules a card's payment category also lists the card spending each
// category moved into it, after the transactions.
//
// It says how the balance came to be: a bar of what the month had (carried in plus budgeted) with the spending taken out
// of it, then the transactions newest first, each with what it adds to Activity as the register shows it (a spend
// negative, a refund positive), as desktop's activity popover lists them. In date order, where the spending passed what
// there was, a red line under that row says so; a Largest sort shows what made the biggest dent. A tap on a row edits it in the entry sheet;
// back from there, the edited row flashes and the totals below it roll to their new figures.
//
// Its note and its page in Edit Categories open from here too, as from its menu (touch and hold), over this sheet.
//
// The bar's figures are the month's own (the view's budgeted, activity and available); carried is what is left of
// available once budgeted and activity are taken out, so the three always add up to the pill.
import { type CSSProperties, Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Account,
  balanceKind,
  type Category,
  type CategoryGroup,
  type Currency,
  MONEY_WORDS,
  type Month,
  type Rules,
  type Target,
  type Transaction,
} from '../../../engine/budget/model';
import type { ActivityParts } from '../../../engine/budget/view';
import type { Change } from '../../../engine/budget/changes';
import type { OpenBudget, Saved } from '../../../engine/budget/session';
import {
  ActionSheet,
  type IosNavStack,
  type IosSheet,
  Section,
  useElementEvent,
  CloseButton,
  segmented,
} from '../../kit';
import { Chevron, NoteSheet } from './budget-sheets';
import { useMoneyWords } from '../../context/hide-amounts';
import { EditCategoriesSheet } from './edit-categories-sheet';
import { askHide } from './edit-list';
import { notePreview } from './note-preview';
import { TargetCard, TargetPage } from './target-page';
import { budgetChange, categoryFills, onPad } from '../../../engine/edit';
import { TransactionSheet } from '../../sheets/entry/add-transaction';
import { formatMonth } from './months';
import { failureWords } from '../../../engine/words/problem';

/** One row of the tape: a transaction, or card spending moved in from a category; what it adds to the month's spending
 * (an outflow adds, a refund takes away) and the sum after it. */
export type Step = (
  | { t: Transaction; moved?: undefined }
  | { t?: undefined; moved: ActivityParts['moved'][number] }
) & {
  key: string;
  spend: number;
  before: number;
  after: number;
};

/** The rows newest first (on one day, in the order the register lists them), each with the spending so far as it added up
 * from the start of the month. The card spending moved in has no date of its own: it is counted first and so lists last,
 * under the transactions, as on desktop. */
export function tape(rows: Transaction[], amounts: Record<string, number>, moved: ActivityParts['moved'] = []): Step[] {
  let sum = 0;
  const add = (amount: number) => {
    const before = sum;
    sum += -amount;
    return { spend: -amount, before, after: sum };
  };
  const first = moved.map((m): Step => ({ moved: m, key: `moved:${m.categoryId}`, ...add(m.amount) }));
  const sorted = rows
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : b.i - a.i))
    .map(({ t }): Step => ({ t, key: t.id, ...add(amounts[t.id] ?? t.amount) }));
  return [...first, ...sorted].reverse();
}

/** The tape ordered by what each row adds to the month's spending, biggest spend first and refunds (negative spend)
 * last; ties keep the tape's date order. The card spending moved in sorts in like any other row. */
export function byLargest(steps: Step[]): Step[] {
  return steps
    .map((step, i) => ({ step, i }))
    .sort((a, b) => b.step.spend - a.step.spend || a.i - b.i)
    .map(({ step }) => step);
}

/** What the sheet reads of the budget's view. */
interface SheetView {
  currency: Currency;
  months: Month[];
  targets?: Record<string, Target>;
  today?: string;
  rules?: Rules;
  categories?: readonly { id: string; income: boolean }[];
  accounts?: readonly Account[];
  groups?: CategoryGroup[];
  hiddenCategories?: Category[];
}

/** A figure in the budget's currency, kept whole beside right-to-left words; `sign` puts a + on money coming in. */
const figureIn =
  (currency: Currency) =>
  (n: number, sign = false) => (
    <bdi className="money">
      {sign && currency.sign(n) > 0 ? '+' : ''}
      {currency.format(n)}
    </bdi>
  );

/** The Target card's Assign: what the number pad's Underfunded fill would budget, as one tap; none when nothing is short. */
function useAssign({
  view,
  month,
  categoryId,
  budgeted,
  onChange,
  onProblem,
}: {
  view: SheetView;
  month: string;
  categoryId: string;
  budgeted: number;
  onChange: (change: Change) => Saved | undefined;
  onProblem: (words: string) => void;
}) {
  const { currency, today, categories, accounts, rules, months } = view;
  const short = useMemo(
    () =>
      today && categories
        ? categoryFills(
            { months, categories, accounts: accounts ?? [], rules, currency, today },
            month,
            categoryId,
          ).find((f) => f.kind === 'underfunded')
        : undefined,
    [today, categories, accounts, rules, months, currency, month, categoryId],
  );
  return short && currency.sign(short.amount - budgeted) > 0
    ? {
        amount: short.amount - budgeted,
        onAssign: () => {
          const change = budgetChange(String(short.amount), budgeted, month, categoryId, onPad(currency), false, rules);
          if (change && change !== 'invalid') {
            const saved = onChange(change);
            if (saved?.saved === false) {
              onProblem(failureWords(saved.problem));
              return;
            }
          }
          onProblem('');
        },
      }
    : undefined;
}

/** The row being edited, and which row to flash on the way back: the one edited, when its figure or day changed. */
function useEditedRow(steps: Step[], currency: Currency) {
  const [editing, setEditing] = useState<Transaction | null>(null);
  const was = useRef<{ id: string; spend: number; date: string } | null>(null);
  const [flash, setFlash] = useState<{ id: string; key: number } | null>(null);
  const edit = (t: Transaction, spend: number) => {
    was.current = { id: t.id, spend, date: t.date };
    setEditing(t);
  };
  useEffect(() => {
    const w = was.current;
    if (!w || editing) return;
    const now = steps.find((x) => x.key === w.id);
    if (now?.t && (currency.sign(now.spend - w.spend) !== 0 || now.t.date !== w.date)) {
      was.current = null;
      setFlash({ id: w.id, key: Date.now() });
    }
  }, [steps, editing]);
  return { editing, setEditing, edit, flash };
}

/** How the balance came to be: a bar of what the month had, with the spending taken out of it, and its three figures. */
function BalanceSummary({
  view,
  budgeted,
  activity,
  available,
  total,
}: {
  view: SheetView;
  budgeted: number;
  activity: number;
  available: number;
  total: number;
}) {
  const { currency } = view;
  const m = figureIn(currency);
  const carried = available - budgeted - activity;
  const scale = Math.max(Math.max(0, carried) + budgeted, total, 0) || 1;
  const pct = (n: number) => `${(Math.max(0, n) / scale) * 100}%`;
  return (
    <div className="bal-card bal-summary">
      <div className="bal-line">
        <span>Available</span>
        <span className={`avail ${balanceKind(currency, available)}`}>{m(available)}</span>
      </div>
      <div
        className="bal-bar"
        role="img"
        aria-label={`${currency.format(carried)} carried plus ${currency.format(budgeted)} budgeted, ${currency.format(-activity)} spent`}
      >
        <span className="seg carried" style={{ width: pct(carried) }} />
        <span className="seg budgeted" style={{ width: pct(budgeted) }} />
        <span className={`bite ${currency.sign(available) < 0 ? 'over' : ''}`} style={{ width: pct(-activity) }} />
      </div>
      <div className="bal-legend">
        <span>
          <i className="dot carried" /> Carried
          <b>{m(carried)}</b>
        </span>
        <span>
          <i className="dot budgeted" /> {MONEY_WORDS[view.rules ?? 'ynab4'].budgeted}
          <b>{m(budgeted)}</b>
        </span>
        <span>
          <i className="dot spent" /> Spent
          <b>{m(-activity)}</b>
        </span>
      </div>
    </div>
  );
}

/** The category's note and its page in Edit Categories. */
function CategoryRows({ note, onOpen }: { note: string; onOpen: (what: 'note' | 'edit') => void }) {
  return (
    <Section>
      <button type="button" className="ios-row" onClick={() => onOpen('note')}>
        {note ? (
          <span className="ios-row-text grow">
            <span className="ios-row-title">{notePreview(note)}</span>
            <span className="ios-row-subtitle">Edit Note</span>
          </span>
        ) : (
          <span className="ios-row-label grow">Add Note</span>
        )}
        <Chevron />
      </button>
      <button type="button" className="ios-row" onClick={() => onOpen('edit')}>
        <span className="ios-row-label grow">Edit Category</span>
        <Chevron />
      </button>
    </Section>
  );
}

type Order = 'date' | 'largest';

function SortBy({ order, onOrder }: { order: Order; onOrder: (order: Order) => void }) {
  return (
    <div className="segmented tape-sort" ref={segmented} role="radiogroup" aria-label="Sort by">
      {(['date', 'largest'] as const).map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: the phone's segmented control, chosen at once
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={order === o}
          className={order === o ? 'on' : ''}
          onClick={() => onOrder(o)}
        >
          {o === 'date' ? 'Date' : 'Largest'}
        </button>
      ))}
    </div>
  );
}

/** One row of the tape: a transaction, which opens to be edited, or card spending moved in. */
function TapeRow({
  step: st,
  className,
  place,
  currency,
  onEdit,
}: {
  step: Step;
  className: string;
  /** Where it is in the list, for the ripple after an edit. */
  place: CSSProperties;
  currency: Currency;
  onEdit: (t: Transaction, spend: number) => void;
}) {
  const m = figureIn(currency);
  const dateParts = (iso: string) => {
    const d = new Date(`${iso}T12:00:00`);
    return { day: d.getDate(), month: d.toLocaleDateString(currency.dates, { month: 'short' }) };
  };
  const fig = (
    <span className="fig">
      <span className={`amt ${currency.sign(st.spend) < 0 ? 'in' : ''}`}>{m(-st.spend, true)}</span>
    </span>
  );
  return st.t ? (
    <button type="button" className={className} style={place} onClick={() => st.t && onEdit(st.t, st.spend)}>
      <span className="tile" aria-hidden="true">
        <b>{dateParts(st.t.date).day}</b>
        <small>{dateParts(st.t.date).month}</small>
      </span>
      <span className="who">
        <b>{st.t.payee || 'No payee'}</b>
        <small>{[st.t.accountName, st.t.split ? st.t.category : '', st.t.memo].filter(Boolean).join(' · ')}</small>
      </span>
      {fig}
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </button>
  ) : (
    <div className={`${className} moved`} style={place}>
      <span className="tile" aria-hidden="true" />
      <span className="who">
        <b>{st.moved.name}</b>
        <small>{st.moved.amount < 0 ? 'Card refunds returned' : 'Card spending funded'}</small>
      </span>
      {fig}
      <span className="chev" aria-hidden="true" />
    </div>
  );
}

/** The rows, where the spending passed what there was, and the total. */
function Tape({
  list,
  byDate,
  money,
  total,
  currency,
  flash,
  onEdit,
}: {
  list: Step[];
  byDate: boolean;
  /** What there was to spend. */
  money: number;
  total: number;
  currency: Currency;
  flash: { id: string; key: number } | null;
  onEdit: (t: Transaction, spend: number) => void;
}) {
  const m = figureIn(currency);
  const over = (n: number) => currency.sign(n - money) > 0;
  const flashAt = flash ? list.findIndex((x) => x.key === flash.id) : -1;
  return (
    <div className="bal-card bal-tape">
      {list.map((st, i) => {
        const crossed = !over(st.before) && over(st.after);
        const cls = ['row', i === flashAt ? 'flash' : ''].join(' ');
        const d = flashAt >= 0 ? flashAt - i : 0;
        return (
          <Fragment key={`${st.key}${i === flashAt ? flash?.key : ''}`}>
            <TapeRow step={st} className={cls} place={{ '--i': i, '--d': d }} currency={currency} onEdit={onEdit} />
            {byDate && crossed && currency.sign(money) > 0 && (
              <div className="cut">
                <span>Ran out here · {m(money)} available</span>
              </div>
            )}
          </Fragment>
        );
      })}
      <div className={`tot ${over(total) ? 'over' : ''} ${flashAt >= 0 ? 'ripple' : ''}`} style={{ '--d': 1 }}>
        <span>Total spent</span>
        <b>
          <Roll n={total} show={(n) => m(n)} />
        </b>
      </div>
      {over(total) && (
        <p className="note">
          {currency.sign(money) > 0 ? (
            <>
              {m(total - money)} over the {m(money)} you had
            </>
          ) : (
            <>{m(total - money)} overspent</>
          )}
        </p>
      )}
    </div>
  );
}

export function CategoryTransactionsSheet({
  budget,
  view,
  month,
  category: asked,
  onChange,
  onClose,
  startOnTarget = false,
}: {
  /** With setTarget, a category that has a target shows its progress and edits it (target-page.tsx). */
  budget: Pick<OpenBudget, 'activity'> & Partial<Pick<OpenBudget, 'setTarget'>>;
  /** The budget's view, which the list is read again for when it changes. With groups, the category's note and its page in Edit Categories open from here. */
  view: SheetView;
  month: string;
  category: Category;
  /** Takes a change the sheet makes itself: an edit desktop must make, which the budget refuses with its reason. */
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
  /** Open on the target's page, the list behind it (a category menu's Edit Target). */
  startOnTarget?: boolean;
}) {
  const sheet = useRef<IosSheet>(null);
  useElementEvent(sheet, 'closed', onClose);
  const { currency } = view;
  const moneyWords = useMoneyWords(currency.format);
  // The category as it is now, renamed or with a new note; none for one that can't be edited (Uncategorized) or is deleted.
  const { groups = [], hiddenCategories = [] } = view;
  const live =
    groups.flatMap((g) => g.categories).find((c) => c.id === asked.id) ??
    hiddenCategories.find((c) => c.id === asked.id);
  const category = live ?? asked;
  const note = live?.note ?? '';
  const [opened, setOpened] = useState<'note' | 'edit' | null>(null);
  // The target's page, pushed over this one, and the question before removing it.
  const nav = useRef<IosNavStack>(null);
  const [targeting, setTargeting] = useState(startOnTarget);
  const [removing, setRemoving] = useState(false);
  const [removeProblem, setRemoveProblem] = useState<string | null>(null);
  const [saveProblem, setSaveProblem] = useState('');
  useElementEvent(nav, 'pop', () => setTargeting(false));
  const target = view.targets?.[category.id];
  const progress = view.months.find((x) => x.month === month)?.targets?.[category.id];
  const setTarget = budget.setTarget;
  const saveTarget = async (t: Target | null) => {
    if (!setTarget) return;
    await setTarget(category.id, t);
    nav.current?.pop();
  };
  const found = useMemo(() => budget.activity(category.id, month), [budget, view, category.id, month]);
  const steps = useMemo(() => tape(found.rows, found.amounts, found.moved), [found]);
  const [order, setOrder] = useState<Order>('date');
  const byDate = order === 'date';
  const list = useMemo(() => (byDate ? steps : byLargest(steps)), [steps, byDate]);
  const [budgeted = 0, activity = 0, available = 0] =
    view.months.find((m) => m.month === month)?.categories[category.id] ?? [];
  const assign = useAssign({ view, month, categoryId: category.id, budgeted, onChange, onProblem: setSaveProblem });
  /** What there was to spend: what came in from last month (less, when it carried overspending in) and this month's budgeted. */
  const money = available - activity;
  const total = steps[0]?.after ?? 0;
  const heading = `${category.name}, ${formatMonth(month, currency.dates, false)}`;

  const { editing, setEditing, edit, flash } = useEditedRow(steps, currency);

  return (
    <>
      <ios-sheet ref={sheet} label={heading}>
        <ios-nav-stack ref={nav}>
          <CloseButton />
          <ios-page heading={heading}>
            <div className="ios-page-body balance-sheet">
              <BalanceSummary view={view} budgeted={budgeted} activity={activity} available={available} total={total} />

              {saveProblem && (
                <p className="entry-save-error" role="alert">
                  {saveProblem}
                </p>
              )}
              {setTarget && view.today && target && (
                <TargetCard
                  target={target}
                  progress={progress}
                  currency={currency}
                  onOpen={() => setTargeting(true)}
                  assign={assign}
                />
              )}

              {live && <CategoryRows note={note} onOpen={setOpened} />}

              <h3 className="ios-section-header">How spending got here</h3>
              {list.length > 0 && <SortBy order={order} onOrder={setOrder} />}
              {list.length === 0 ? (
                <div className="ios-empty">
                  <strong>No transactions</strong>
                  Nothing in {category.name} in {formatMonth(month, currency.dates)}.
                </div>
              ) : (
                <Tape
                  list={list}
                  byDate={byDate}
                  money={money}
                  total={total}
                  currency={currency}
                  flash={flash}
                  onEdit={edit}
                />
              )}
            </div>
          </ios-page>
          {targeting && setTarget && view.today && (
            <TargetPage
              category={category}
              month={month}
              today={view.today}
              target={target}
              currency={currency}
              onSave={saveTarget}
              onRemove={() => setRemoving(true)}
              problem={removeProblem}
            />
          )}
        </ios-nav-stack>
        <ActionSheet
          open={removing}
          title={`Remove ${category.name}’s target? Nothing budgeted changes.`}
          action="Remove Target"
          onAction={() => {
            setRemoving(false);
            setRemoveProblem(null);
            saveTarget(null).catch((e) => setRemoveProblem(failureWords(e)));
          }}
          onCancel={() => setRemoving(false)}
        />
      </ios-sheet>
      {editing && <TransactionSheet editing={editing} onClose={() => setEditing(null)} />}
      {opened === 'note' && (
        <NoteSheet
          title={category.name}
          note={note}
          onSave={(text) => onChange({ categoryNote: category.id, note: text ?? '' })}
          onClose={() => setOpened(null)}
        />
      )}
      {opened === 'edit' && (
        <EditCategoriesSheet
          groups={groups}
          hidden={hiddenCategories}
          asksHide={(change) => askHide(view, month, change, moneyWords)}
          startAt={category.id}
          onChange={onChange}
          onClose={() => {
            setOpened(null);
            // Deleted there: nothing is left to show the details of.
            if (!live) sheet.current?.close();
          }}
        />
      )}
    </>
  );
}

/** A figure that rolls from what it was to what it is when it changes, unless motion is reduced. */
function Roll({ n, show }: { n: number; show: (n: number) => ReactNode }) {
  const [v, setV] = useState(n);
  const from = useRef(n);
  useEffect(() => {
    const a = from.current;
    from.current = n;
    if (
      a === n ||
      typeof requestAnimationFrame !== 'function' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return setV(n);
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 600);
      setV(p < 1 ? a + (n - a) * (1 - (1 - p) ** 3) : n);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [n]);
  return <>{show(v)}</>;
}
