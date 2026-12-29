// New YNAB's inspector, in the side panel at the budget page's reading end (ui/SidePanel.tsx): with a category
// selected, what its Available is made of and its Target card, to create, edit, snooze or remove the target; with none,
// the month's targets, those still short listed to pick from. Its width comes out of the page's, so the months that fit
// are counted without it (BudgetPage measures the page beside it). Opened from the inspector button over the names, by clicking a category's
// name, or from a category's menu (Target…); ✕ or Escape shuts it. Targets are kept beside the budget, never in YNAB 4's
// files (engine/sync/entries-file.ts), so YNAB 4 shows none of this.
import { createContext, type ReactNode, useContext, useRef, useState } from 'react';
import {
  addMonths,
  type Category,
  MONEY_WORDS,
  type Month,
  roundAmount,
  RULES_WORDS,
  type Target,
  type TargetProgress,
  UNCATEGORIZED,
} from '../../engine/budget/model';
import {
  type AutoAssignOption,
  autoAssignInputs,
  autoAssignMonthLabel,
  autoAssignOption,
  autoAssignOptions,
  autoAssignQuestion,
  cardOfPayment,
  describeTarget,
  TARGET_WORDS,
} from '../../engine/budget/plan';
import { CardPanel } from './CardPanel';
import { BalancePill } from './BalancePill';
import { CardTitle, FoldCard, Line } from './insp-parts';
import { useChange, useOpenBudget, useView } from '../data/context';
import { cellOf } from '../model/budget-grid';
import { overspentTotal, upcomingTotal } from '../model/inspector-totals';
import { type PickedFrom, pickedTotals } from '../model/selection';
import { monthName, monthOf } from '../model/months';
import { fillAdds, quickBudgetFills } from '../model/quick-budget';
import {
  autoAssignChange,
  budgetTo,
  cellFills,
  coverAmong,
  amountAsked,
  dayAsked,
  DAYS,
  dueAsked,
  everyFor,
  formOf,
  quickBudgetChange,
  type TargetEvery,
  type TargetForm,
  targetOf,
  typedAmount,
  underfundedChange,
  wholeAsked,
  type HideOffer,
  type hideOffer,
} from '../../engine/edit';
import { Money } from '../ui/Money';
import { NoteEditor } from '../ui/NoteEditor';
import { Button, Confirm, MoneyField, Select, Stack, Text } from '../kit';
import { SidePanel } from '../ui/SidePanel';
import { failureWords } from '../model/sync-note';
import { UNCATEGORIZED_GROUP_NAME } from './uncategorized';

/**
 * The categories picked, in the order picked (model/selection.ts), and how a row picks: `inspect` one alone (a click on
 * its name, its menu's Target…), `pick` adds or takes away some (the checkboxes) (CategoryTable, CategoryNames).
 */
export const InspectContext = createContext<{
  /** Picks one alone and takes the focus to the inspector (its menu's Target…). */
  inspect: (categoryId: string) => void;
  /** Picks one alone and leaves the focus where it is: a click on its name, its Budgeted figure or its Available. Only
   * a name's click opens a shut inspector (picksOpenInspector). */
  select: (categoryId: string, from: PickedFrom) => void;
  pick: (categoryIds: readonly string[], on: boolean) => void;
  /** What to ask before hiding a category or group that still holds money in the month the inspector reads; null when nothing. */
  asksHide: (what: Parameters<typeof hideOffer>[2]) => HideOffer | null;
}>({ inspect: () => {}, select: () => {}, pick: () => {}, asksHide: () => null });
export const useInspect = () => useContext(InspectContext);
/**
 * What is picked, and the month the inspector reads, whose Budgeted field a click on a name opens. Apart from the ways to
 * pick, which never change: every cell has those, and a pick would redraw them all. The groups read this one, and tell
 * each row its own part of it.
 */
export const PickedContext = createContext<{ selected: readonly string[]; month?: string }>({ selected: [] });
export const usePicked = () => useContext(PickedContext);

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** `asked` changes each time it is asked for again while open, which brings focus back to it, as a new category does. */
export function Inspector({
  month,
  picked,
  asked,
  inView,
  onPick,
  onClose,
}: {
  month: Month;
  picked: readonly string[];
  asked: number;
  inView?: InView;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const view = useView();
  const all: Category[] = [...view.groups.flatMap((g) => g.categories), ...view.hiddenCategories];
  // Only those still in the budget: one deleted since it was picked drops out.
  const chosen = all.filter((c) => picked.includes(c.id));
  const category = chosen.length === 1 ? chosen[0] : undefined;
  const named = monthName(month.month, view.currency.dates);
  // Uncategorized Transactions, picked alone: what its Available is made of, as YNAB shows it. Nothing is assigned to it,
  // so it has no target and no Auto-Assign. Among others it is left out, as YNAB's count and names leave it out.
  if (chosen.length === 0 && picked.includes(UNCATEGORIZED)) {
    const [budgeted, activity, available] = cellOf(month, UNCATEGORIZED);
    return (
      <SidePanel
        className="dd-inspector"
        label="Inspector"
        titleId="dd-insp-title"
        title={UNCATEGORIZED_GROUP_NAME}
        subtitle={named}
        actions={
          <Button variant="bare" onPress={() => onPick(null)}>
            All targets
          </Button>
        }
        asked={asked}
        shows={picked.join()}
        onClose={onClose}
      >
        <Stack style={{ gap: 12, padding: '10px 14px' }}>
          <AvailableCard
            start={available - budgeted - activity}
            budgeted={budgeted}
            activity={activity}
            available={available}
          >
            <TotalsLines month={month} ids={[UNCATEGORIZED]} />
          </AvailableCard>
        </Stack>
      </SidePanel>
    );
  }
  if (chosen.length > 1)
    return (
      <SidePanel
        className="dd-inspector"
        label="Inspector"
        titleId="dd-insp-title"
        title={`${chosen.length} categories selected`}
        subtitle={named}
        actions={
          <Button variant="bare" onPress={() => onPick(null)}>
            Clear
          </Button>
        }
        asked={asked}
        shows={picked.join()}
        onClose={onClose}
      >
        <SelectionInspector month={month} categories={chosen} />
      </SidePanel>
    );
  return (
    <SidePanel
      className="dd-inspector"
      label="Inspector"
      titleId="dd-insp-title"
      title={category ? category.name : named}
      subtitle={category ? named : 'Select a category to see or set its target.'}
      actions={
        category && (
          <Button variant="bare" onPress={() => onPick(null)}>
            All targets
          </Button>
        )
      }
      asked={asked}
      shows={picked.join()}
      onClose={onClose}
    >
      {category ? (
        <CategoryInspector key={category.id} month={month} category={category} />
      ) : (
        <MonthTargets month={month} inView={inView} onPick={onPick} />
      )}
    </SidePanel>
  );
}

/**
 * Several categories picked: what their Available is made of, added up, as new YNAB's "N Categories Selected" shows, and
 * Auto-Assign for them alone. Their names, under the figures, say which they are.
 */
function SelectionInspector({ month, categories }: { month: Month; categories: Category[] }) {
  const view = useView();
  const t = pickedTotals(
    month,
    categories.map((c) => c.id),
    view.currency,
  );
  return (
    <Stack style={{ gap: 12, padding: '10px 14px' }}>
      <Text className="dd-insp-names">{categories.map((c) => c.name).join(', ')}</Text>
      <AvailableCard start={t.start} budgeted={t.budgeted} activity={t.activity} available={t.available}>
        <TotalsLines month={month} ids={categories.map((c) => c.id)} />
      </AvailableCard>
      <CoverCard month={month} categoryIds={categories.map((c) => c.id)} />
      <FillCard month={month} categoryIds={categories.map((c) => c.id)} />
    </Stack>
  );
}

function CategoryInspector({ month, category }: { month: Month; category: Category }) {
  const view = useView();
  const [budgeted, activity, available] = cellOf(month, category.id);
  const start = available - budgeted - activity;
  const target = view.targets?.[category.id];
  const progress = month.targets?.[category.id];
  const cardId = cardOfPayment(view, category.id);
  const nynab = view.rules === 'nynab';
  // What the schedules will still do to the category this month (a card's payment has its figure in Month.bills alone).
  const coming = month.upcoming[category.id] ?? -(month.bills?.[category.id]?.due ?? 0);
  const after =
    nynab && view.currency.sign(coming) !== 0 ? roundAmount(available + coming, view.currency.digits) : undefined;
  // 'credit' is all card spending; 'cash' may be partly card spending, which the view doesn't split.
  const overspending = nynab && view.currency.sign(available) < 0 ? month.categories[category.id]?.[3] : undefined;
  const about =
    overspending === 'credit'
      ? 'Overspent on a credit card: it becomes card debt.'
      : overspending === 'cash'
        ? 'Cash overspending comes off next month’s Ready to Assign; any of it spent on a card becomes card debt.'
        : undefined;
  return (
    <Stack style={{ gap: 12, padding: '10px 14px' }}>
      <AvailableCard
        start={start}
        budgeted={budgeted}
        activity={activity}
        available={available}
        about={about}
        pill={
          <BalancePill
            available={available}
            carry={month.categories[category.id]?.[3] === 'carry'}
            credit={month.categories[category.id]?.[3] === 'credit'}
            target={progress}
            cardShort={month.cardShort?.[category.id]}
            bills={month.bills?.[category.id]}
          />
        }
      >
        <TotalsLines month={month} ids={[category.id]} after={after} />
      </AvailableCard>
      {cardId && <CardPanel month={month} categoryId={category.id} cardId={cardId} />}
      <TargetCard month={month} category={category} target={target} progress={progress} />
      <FillCard month={month} categoryId={category.id} />
      <NoteCard category={category} />
    </Stack>
  );
}

/** The category's own note, the one the table's note icon opens (CategoryNames' NameNote), in the same editor. */
function NoteCard({ category }: { category: Category }) {
  const change = useChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const note = category.note ?? '';
  return (
    <FoldCard name="Note" icon="note" headless={!note}>
      <Button
        ref={trigger}
        variant="bare"
        className="dd-insp-pick"
        aria-label={note ? `Edit note, ${category.name}` : undefined}
        aria-description={note || undefined}
        onPress={() => setOpen(true)}
      >
        {/* The whole note, wrapped as typed: a pick line otherwise cuts its first child short. */}
        <span
          dir="auto"
          style={note ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } : { color: 'var(--d-muted)' }}
        >
          {note || 'Add a note'}
        </span>
      </Button>
      {open && (
        <NoteEditor
          triggerRef={trigger}
          note={note}
          onSave={(n) => change({ categoryNote: category.id, note: n })}
          onClose={() => setOpen(false)}
        />
      )}
    </FoldCard>
  );
}

/**
 * What Available is made of: what was left from last month, what was budgeted and spent this month, and what is left. A
 * category's, or with none selected the whole month's, as YNAB's month summary (the budget's column heads show no totals).
 */
function AvailableCard({
  start,
  budgeted,
  activity,
  available,
  heading,
  about,
  pill,
  children,
}: {
  start: number;
  budgeted: number;
  activity: number;
  available: number;
  heading?: string;
  about?: string;
  /** One category's Available, in the pill its row has; a sum is plain, as a group's is in the table. */
  pill?: ReactNode;
  children?: ReactNode;
}) {
  const view = useView();
  return (
    <FoldCard name="Summary" icon={heading ? 'filter' : 'budget'} title={heading}>
      <Line label="Left over from last month" amount={start} />
      <Line label={`${MONEY_WORDS[view.rules ?? 'ynab4'].budgeted} this month`} amount={budgeted} />
      <Line label="Activity" amount={activity} />
      {pill ? (
        <div className="dd-insp-line" data-strong style={{ alignItems: 'center' }}>
          <span>Available</span>
          {pill}
        </div>
      ) : (
        <Line label="Available" amount={available} strong />
      )}
      {about && <Text style={{ color: 'var(--d-muted)' }}>{about}</Text>}
      {children}
    </FoldCard>
  );
}

/**
 * The inspector's two Toolkit for YNAB figures, read from the engine's Month: what the categories it reads (picked, or
 * all when none) are overspent, and what their schedules will do this month, signed as Activity. Each shown only when
 * nonzero.
 */
function TotalsLines({ month, ids, after }: { month: Month; ids: readonly string[]; after?: number }) {
  const view = useView();
  const overspent = overspentTotal(month, ids, view.currency);
  const upcoming = upcomingTotal(month, ids, view.currency);
  const name = monthName(month.month, view.currency.dates, false);
  if (overspent === 0 && upcoming === 0 && after === undefined) return null;
  return (
    <div className="dd-insp-part">
      {overspent !== 0 && <Line label="Total overspent" amount={overspent} colored />}
      {upcoming !== 0 && <Line label={`Upcoming in ${name}`} amount={upcoming} />}
      {after !== undefined && <Line label="Available after upcoming" amount={after} colored />}
    </div>
  );
}

/**
 * What fills the month's budgeted amounts, for the month, the categories picked, or one: new YNAB's Auto-Assign on a budget
 * kept on its rules, YNAB 4's Quick Budget otherwise. The same card in the same place either way; the rules pick its options.
 */
function FillCard(props: { month: Month; categoryId?: string; categoryIds?: readonly string[] }) {
  const view = useView();
  return view.rules === 'nynab' ? <AutoAssignCard {...props} /> : <QuickBudgetCard {...props} />;
}

/**
 * YNAB 4's Quick Budget as a card (QuickBudget.tsx has it as the month's menu): for one category, what its budgeted cell's
 * menu offers, set at once; for the month or the categories picked, the month's fills, each with what it would add, asked
 * first as YNAB 4's are. A fill of the picked fills theirs alone (the change's categoryIds). Undone from Edit → Undo.
 */
function QuickBudgetCard({
  month,
  categoryId,
  categoryIds,
}: {
  month: Month;
  categoryId?: string;
  categoryIds?: readonly string[];
}) {
  const view = useView();
  const change = useChange();
  const { currency } = view;
  const [asking, setAsking] = useState<string | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement | null>());
  const trigger = useRef<HTMLButtonElement | null>(null);
  trigger.current = asking ? (buttons.current.get(asking) ?? null) : null;
  const named = monthName(month.month, currency.dates);
  const button = (name: string, label: string, amount: number, disabled: boolean, onPress: () => void) => (
    <Button
      key={name}
      ref={(b: HTMLButtonElement | null) => {
        buttons.current.set(name, b);
      }}
      variant="bare"
      className={`dd-insp-pick dd-insp-assign${name === 'underfunded' ? ' dd-insp-lead' : ''}`}
      isDisabled={disabled}
      onPress={onPress}
    >
      <span>{label}</span>
      <Money amount={amount} symbol />
    </Button>
  );
  if (categoryId) {
    const fills = cellFills(view.months, month.month, categoryId, view.today, currency, month.targets?.[categoryId]);
    const now = month.categories[categoryId]?.[0] ?? 0;
    return (
      <FoldCard name="Quick budget" icon="bolt">
        {fills.length ? (
          fills.map((f) =>
            button(f.kind, f.label, f.amount, false, () => {
              const c = budgetTo(f.amount, now, month.month, categoryId, currency);
              if (c) change(c);
            }),
          )
        ) : (
          <Text className="dd-insp-names">Nothing to fill in.</Text>
        )}
      </FoldCard>
    );
  }
  // The categories a month's fill reads: those the page lists (hidden ones aside, as YNAB 4's), or the picked among them.
  const listed = view.groups.flatMap((g) => g.categories).map((c) => c.id);
  const ids = categoryIds ? listed.filter((id) => categoryIds.includes(id)) : listed;
  const fills = quickBudgetFills(view.months, month.month, view.today, currency, categoryIds && ids.length);
  // New YNAB's Auto-Assign "Underfunded", first while a target falls short (QuickBudget.tsx's menu offers it too).
  const whole = underfundedChange(month);
  const short: Record<string, number> =
    whole && 'underfunded' in whole
      ? Object.fromEntries(Object.entries(whole.underfunded).filter(([id]) => !categoryIds || ids.includes(id)))
      : {};
  const shortBy = roundAmount(
    Object.values(short).reduce((a, b) => a + b, 0),
    currency.digits,
  );
  const shortCount = Object.keys(short).length;
  const asked = asking ? fills.find((f) => f.kind === asking) : undefined;
  const apply = () => {
    if (asking === 'underfunded') {
      if (shortCount) change({ underfunded: short, month: month.month });
    } else if (asked) change(quickBudgetChange(asked.kind, month.month, view.today, categoryIds && ids));
    setAsking(null);
  };
  return (
    <FoldCard name="Quick budget" icon="bolt">
      {shortCount > 0 && button('underfunded', TARGET_WORDS.fill, shortBy, false, () => setAsking('underfunded'))}
      {fills.map((f) => {
        const { categories, adds } = fillAdds(view.months, f.kind, month.month, ids, view.today, currency.digits);
        return button(f.kind, f.label, adds, !categories, () => setAsking(f.kind));
      })}
      {asking && (
        <Confirm
          triggerRef={trigger}
          message={
            asking === 'underfunded'
              ? TARGET_WORDS.fillQuestion(shortCount, named, currency.format(shortBy))
              : (asked?.question ?? '')
          }
          okText={asking === 'underfunded' ? TARGET_WORDS.fill : asked?.label}
          onConfirm={apply}
          onCancel={() => setAsking(null)}
        />
      )}
    </FoldCard>
  );
}

/**
 * Overspending covered among the categories picked: the overspent ones given what they are short from those with money,
 * in the order picked (engine/edit coverAmong), as one move undone at once. Shown only when one is overspent and another
 * has money; what can't be covered from them is said, not taken from Available to Budget.
 */
function CoverCard({ month, categoryIds }: { month: Month; categoryIds: readonly string[] }) {
  const view = useView();
  const change = useChange();
  const { currency } = view;
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [asking, setAsking] = useState(false);
  const overspent = categoryIds.filter((id) => currency.sign(month.categories[id]?.[2] ?? 0) < 0);
  const { change: cover, covered, short } = coverAmong(month, categoryIds, currency.digits);
  if (!overspent.length || !cover) return null;
  const n = overspent.length === 1 ? 'the overspent category' : `the ${overspent.length} overspent categories`;
  return (
    <FoldCard name="Cover overspending" icon="plus-circle">
      <Button ref={trigger} variant="bare" className="dd-insp-pick dd-insp-assign" onPress={() => setAsking(true)}>
        <span>From the others picked</span>
        <Money amount={covered} symbol />
      </Button>
      {currency.sign(short) > 0 && <Line label="Still overspent" amount={-short} />}
      {asking && (
        <Confirm
          triggerRef={trigger}
          message={`Move ${currency.format(covered)} into ${n} from the others picked that have money available?${currency.sign(short) > 0 ? ` ${currency.format(short)} stays overspent.` : ''}`}
          okText="Cover overspending"
          onConfirm={() => {
            change(cover);
            setAsking(false);
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </FoldCard>
  );
}

/**
 * New YNAB's Auto-Assign card, on a budget kept on its rules: the month's options (engine/budget/plan/auto-assign.ts) with the
 * figures YNAB's panel shows, or one category's. A month's is asked first, as it changes many categories; a category's
 * is applied at once, as its budgeted cell's menu applies it. Either is undone from Edit → Undo.
 */
function AutoAssignCard({
  month,
  categoryId,
  categoryIds,
}: {
  month: Month;
  categoryId?: string;
  categoryIds?: readonly string[];
}) {
  const view = useView();
  const change = useChange();
  const { currency } = view;
  const inputs = autoAssignInputs(view, month.month);
  // A card's payment category on its own is offered what was paid to the card, last month and on average, as YNAB does.
  // Several picked: each of them on its own, as its own inspector would, added up; asked first, as a month's is.
  const options = categoryId
    ? autoAssignOptions({ ...inputs, categoryIds: [categoryId] }, false)
    : categoryIds
      ? autoAssignOptions(
          { ...inputs, categoryIds: inputs.categoryIds.filter((id) => categoryIds.includes(id)) },
          false,
        )
      : autoAssignOptions(inputs);
  const [asking, setAsking] = useState<AutoAssignOption | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement | null>());
  const trigger = useRef<HTMLButtonElement | null>(null);
  trigger.current = asking ? (buttons.current.get(asking.kind) ?? null) : null;
  const apply = (o: AutoAssignOption) => {
    const c = autoAssignChange(o, month.month);
    if (c) change(c);
  };
  return (
    <FoldCard name="Auto-Assign" icon="bolt">
      {options.map((o) => (
        <Button
          key={o.kind}
          ref={(b: HTMLButtonElement | null) => {
            buttons.current.set(o.kind, b);
          }}
          variant="bare"
          className={`dd-insp-pick dd-insp-assign${o.kind === 'underfunded' ? ' dd-insp-lead' : ''}`}
          isDisabled={!Object.keys(o.assign).length}
          onPress={() => (categoryId ? apply(o) : setAsking(o))}
        >
          <span>{categoryId ? o.label : autoAssignMonthLabel(o.kind)}</span>
          <Money amount={o.figure} symbol />
        </Button>
      ))}
      {asking && (
        <Confirm
          triggerRef={trigger}
          message={autoAssignQuestion(
            asking,
            monthName(month.month, currency.dates),
            monthName(addMonths(month.month, -1), currency.dates),
            currency.format,
          )}
          okText={autoAssignMonthLabel(asking.kind)}
          onConfirm={() => {
            apply(asking);
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </FoldCard>
  );
}

function TargetCard({
  month,
  category,
  target,
  progress,
}: {
  month: Month;
  category: Category;
  target: Target | undefined;
  progress: TargetProgress | undefined;
}) {
  const view = useView();
  const open = useOpenBudget();
  const change = useChange();
  const { currency } = view;
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (t: Target | null) => {
    setBusy(true);
    setProblem(null);
    try {
      await open.setTarget(category.id, t);
      setEditing(false);
    } catch (e) {
      setProblem(failureWords(e));
    } finally {
      setBusy(false);
    }
  };
  if (editing || !target)
    return editing ? (
      <TargetEditor
        category={category}
        month={month}
        target={target}
        busy={busy}
        problem={problem}
        onSave={(t) => void save(t)}
        onCancel={() => setEditing(false)}
      />
    ) : (
      <FoldCard name="Target" icon="target">
        <Text style={{ color: 'var(--d-muted)' }}>
          How much does {category.name} need? A target says what to budget each month to get there.
        </Text>
        <Button onPress={() => setEditing(true)}>Create target</Button>
      </FoldCard>
    );
  const snoozed = target.snoozed === month.month;
  const percent = progress?.percent ?? 0;
  const nynab = view.rules === 'nynab';
  // Auto-Assign's Underfunded for this category alone, applied as its card below applies it.
  const fill =
    nynab && progress?.state === 'underfunded'
      ? autoAssignOption('underfunded', { ...autoAssignInputs(view, month.month), categoryIds: [category.id] }, false)
      : undefined;
  const fillChange = fill && autoAssignChange(fill, month.month);
  // While it falls short, a line that would only say the short amount again is left out.
  const repeats = (n: number) =>
    progress?.state === 'underfunded' && currency.sign(roundAmount(n - progress.underfunded, currency.digits)) === 0;
  return (
    <FoldCard name="Target" icon="target">
      <Text style={{ fontWeight: 'var(--fw-semibold)' }}>
        {describeTarget(
          target,
          (n) => currency.format(n),
          (m) => monthName(m, currency.dates),
        )}
      </Text>
      {progress ? (
        <>
          <div className="dd-insp-meter" aria-hidden="true" data-state={progress.state}>
            <span style={{ inlineSize: `${percent}%` }} />
          </div>
          <div className="dd-insp-line">
            <Text style={{ color: progress.state === 'underfunded' ? 'var(--d-credit-fg)' : 'var(--d-muted)' }}>
              {progress.state === 'snoozed'
                ? TARGET_WORDS.snoozed
                : progress.state === 'underfunded'
                  ? TARGET_WORDS.needed(currency.format(progress.underfunded))
                  : `${percent}% funded`}
            </Text>
            {nynab && (progress.state === 'underfunded' || progress.state === 'snoozed') && (
              <Text style={{ color: 'var(--d-muted)' }}>{percent}% funded</Text>
            )}
          </div>
          {target.type !== 'TB' && !repeats(progress.asks) && <Line label="Needed this month" amount={progress.asks} />}
          {progress.balance === undefined ? (
            <Line label="Funded" amount={progress.funded} />
          ) : (
            <>
              <Line label={progress.payoff ? 'Needed for payoff' : 'Balance needed'} amount={progress.balance} />
              <Line
                label={progress.payoff ? 'Available for payment' : 'Current balance'}
                amount={cellOf(month, category.id)[2]}
              />
            </>
          )}
          {!repeats(progress.left) && <Line label="To go" amount={progress.left} strong />}
          {fill && fillChange && (
            <Button variant="primary" onPress={() => change(fillChange)}>
              <span>
                Assign <Money amount={fill.figure} symbol /> more this month
              </span>
            </Button>
          )}
        </>
      ) : (
        <Text style={{ color: 'var(--d-muted)' }}>
          It starts in {monthName((target.created ?? month.month).slice(0, 7), currency.dates)}.
        </Text>
      )}
      {problem && (
        <Text role="alert" style={{ color: 'var(--d-warn-fg)' }}>
          {problem}
        </Text>
      )}
      <div className="dd-insp-actions">
        <Button onPress={() => setEditing(true)}>Edit target</Button>
        <Button
          variant="bare"
          isDisabled={busy}
          onPress={() => void save({ ...target, snoozed: snoozed ? null : month.month })}
        >
          {snoozed ? 'Unsnooze' : 'Snooze this month'}
        </Button>
        <Button variant="bare" isDisabled={busy} onPress={(e) => setRemoving(e.target as HTMLElement)}>
          Remove
        </Button>
      </div>
      {removing && (
        <Confirm
          triggerRef={{ current: removing }}
          message={`Remove ${category.name}’s target? Nothing budgeted changes.`}
          okText="Remove"
          onConfirm={() => {
            setRemoving(null);
            void save(null);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </FoldCard>
  );
}

/** The target editor's switch, as the phone's page has it; every other choice is under Custom. */
const OFTEN: readonly (readonly [TargetEvery, string])[] = [
  ['week', 'Weekly'],
  ['month', 'Monthly'],
  ['year', 'Yearly'],
];

function TargetEditor({
  category,
  month,
  target,
  busy,
  problem,
  onSave,
  onCancel,
}: {
  category: Category;
  month: Month;
  target: Target | undefined;
  busy: boolean;
  problem: string | null;
  onSave: (t: Target) => void;
  onCancel: () => void;
}) {
  const view = useView();
  const { currency } = view;
  const [form, setForm] = useState<TargetForm>(() => formOf(target, currency));
  const [missing, setMissing] = useState<string | null>(null);
  const set = (f: Partial<TargetForm>) => {
    setMissing(null);
    setForm((x) => ({ ...x, ...f }));
  };
  const due = dueAsked(form.every);
  // Due months from this month, three years on; "No date" first where a date is optional.
  const months = Array.from({ length: 37 }, (_, i) =>
    addMonths(monthOf(view.today) > month.month ? monthOf(view.today) : month.month, i),
  );
  const dueOptions: (readonly [string, string])[] = [
    ...(due === 'optional' || !form.due ? [['', due === 'optional' ? 'No date' : 'Choose a month'] as const] : []),
    ...months.map((m) => [m, monthName(m, currency.dates)] as const),
  ];
  if (form.due && !months.includes(form.due)) dueOptions.push([form.due, monthName(form.due, currency.dates)]);
  const customs = everyFor(target).filter(([every]) => !OFTEN.some(([often]) => often === every));
  const custom = customs.some(([every]) => every === form.every);
  const typed = typedAmount(form.amount, currency);
  const figure = typed ? ` ${currency.format(typed)}` : '';
  const nextTime = `Next ${form.every === 'months' ? 'time' : form.every} I want to`;
  const draft = targetOf(form, target, view.today, currency);
  const submit = () => {
    if ('problem' in draft) return setMissing(draft.problem);
    onSave(draft);
  };
  return (
    <form
      className="dd-insp-card dd-insp-form dd-target-form"
      aria-label={`${category.name}’s target`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <CardTitle icon="target">{target ? 'Edit target' : 'Create target'}</CardTitle>
      {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form's fieldset */}
      <div className="dd-rows-control dd-rows-tray dd-target-often" role="group" aria-label="How often">
        {OFTEN.map(([every, label]) => (
          <button
            key={every}
            type="button"
            aria-pressed={form.every === every}
            onClick={() => form.every !== every && set({ every })}
          >
            {label}
          </button>
        ))}
        <button type="button" aria-pressed={custom} onClick={() => !custom && set({ every: customs[0][0] })}>
          Custom
        </button>
      </div>
      {custom && (
        <div className="dd-insp-field">
          <span>Kind of target</span>
          <Select
            aria-label="Kind of target"
            options={customs}
            value={form.every}
            onChange={(every: TargetEvery) => set({ every })}
          />
        </div>
      )}
      {amountAsked(form.every) && (
        <div className="dd-insp-field">
          <span>
            {form.every === 'balance' ? 'I want a balance of' : form.every === 'debt' ? 'I pay each month' : 'I need'}
          </span>
          <MoneyField
            currency={currency}
            value={form.amount}
            onChange={(amount) => set({ amount })}
            aria-label="Amount"
            placeholder={currency.format(0)}
            autoFocus
          />
        </div>
      )}
      {form.every === 'week' && (
        <div className="dd-insp-field">
          <span>By</span>
          <Select
            aria-label="Weekday"
            options={WEEKDAYS.map((d, i) => [i, d] as const)}
            value={form.weekday}
            onChange={(weekday: number) => set({ weekday })}
          />
        </div>
      )}
      {form.every === 'months' && (
        <div className="dd-insp-field">
          <span>Every</span>
          <Select
            aria-label="Every how many months"
            options={Array.from({ length: 10 }, (_, i) => [i + 2, `${i + 2} months`] as const)}
            value={form.months}
            onChange={(n: number) => set({ months: n })}
          />
        </div>
      )}
      {due && (
        <div className="dd-target-when">
          {dayAsked(form.every) && (
            <div className="dd-insp-field">
              <span>By</span>
              <Select
                aria-label="Due day"
                options={DAYS}
                value={form.day}
                onChange={(day: number | null) => set({ day })}
              />
            </div>
          )}
          <div className="dd-insp-field">
            <span>{form.every === 'months' || form.every === 'year' ? 'Next due' : 'Due month'}</span>
            <Select
              aria-label="Due month"
              options={dueOptions}
              value={form.due}
              onChange={(d: string) => set({ due: d })}
            />
          </div>
        </div>
      )}
      {wholeAsked(form.every) && (
        <div className="dd-insp-field">
          <span>{nextTime}</span>
          <Select
            aria-label={nextTime}
            options={[
              [true, `Set aside another${figure}`],
              [false, `Refill up to${figure}`],
            ]}
            value={form.whole}
            onChange={(whole: boolean) => set({ whole })}
          />
          <small>
            {form.whole
              ? 'Adds the full amount again, whatever is left over.'
              : 'Adds only what was spent, up to the amount.'}
          </small>
        </div>
      )}
      {!('problem' in draft) && (
        <p className="dd-target-sum">
          {describeTarget(
            draft,
            (n) => currency.format(n),
            (m) => monthName(m, currency.dates),
          )}
        </p>
      )}
      {(missing || problem) && (
        <Text role="alert" style={{ color: 'var(--d-warn-fg)' }}>
          {missing ?? problem}
        </Text>
      )}
      <div className="dd-insp-actions">
        <Button type="submit" variant="primary" isDisabled={busy}>
          Save target
        </Button>
        <Button variant="bare" onPress={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/**
 * The categories a filter or search leaves in the table, and its name: the month's figures add up those alone, as YNAB's
 * summary does under a filter (without this, under Overspent it said Available $2,000.67 while YNAB's said −$925.00).
 */
export type InView = { ids: readonly string[]; name: string };

/** On new YNAB's rules, what later months have assigned, in all and month by month; nothing while that is zero. */
function FutureCard({ month }: { month: Month }) {
  const view = useView();
  const { currency } = view;
  if (view.rules !== 'nynab') return null;
  const later = view.months.filter((m) => m.month > month.month && currency.sign(m.budgeted) !== 0);
  const total = roundAmount(
    later.reduce((n, m) => n + m.budgeted, 0),
    currency.digits,
  );
  if (currency.sign(total) === 0) return null;
  return (
    <FoldCard name={RULES_WORDS.assignedLater} icon="calendar">
      {later.map((m) => (
        <Line key={m.month} label={monthName(m.month, currency.dates)} amount={m.budgeted} />
      ))}
      <Line label="Total" amount={total} strong />
    </FoldCard>
  );
}

/** How many short categories are listed before Show all. */
const SHORT_SHOWN = 5;

/** With no category selected: the month's figures and what its targets ask, what fills them, then each short one, a way in. */
function MonthTargets({ month, inView, onPick }: { month: Month; inView?: InView; onPick: (id: string) => void }) {
  const view = useView();
  const all: Category[] = [...view.groups.flatMap((g) => g.categories), ...view.hiddenCategories];
  const [allShort, setAllShort] = useState(false);
  const targets = Object.entries(month.targets ?? {});
  // Under a filter or search, the targets of what it lists, as the figures above them are.
  const entries = inView ? targets.filter(([id]) => inView.ids.includes(id)) : targets;
  const need = entries.reduce((n, [, t]) => n + t.asks, 0);
  const short = entries.filter(([, t]) => t.state === 'underfunded');
  const shortBy = short.reduce((n, [, t]) => n + t.underfunded, 0);
  const future = <FutureCard month={month} />;
  const autoAssign = <FillCard month={month} />;
  // No category picked: the whole month's categories, or the ones a filter or search leaves in the table (inView).
  const totalsFor = inView ? inView.ids : [UNCATEGORIZED, ...all.map((c) => c.id)];
  // The month's own figures, the engine's totals for it, so they add up as each category's do.
  // Under a filter or search, the categories it lists, added up (selection.ts pickedTotals), and said so in its heading.
  const viewed = inView && pickedTotals(month, inView.ids, view.currency);
  const more = (
    <>
      <TotalsLines month={month} ids={totalsFor} />
      {entries.length > 0 && (
        <div className="dd-insp-part">
          {/* What the targets ask of this month, added up: not "Needed this month" beside YNAB's "November's Targets", a
              total YNAB counts differently (its API doesn't say how), which read as a wrong number. */}
          <Line label="Asked for by targets" amount={need} />
          {/* Not "Underfunded": Auto-Assign's, below, also covers overspending and what the cards owe. */}
          <Line label="Still needed" amount={shortBy} />
        </div>
      )}
    </>
  );
  const summary = viewed ? (
    <AvailableCard
      start={viewed.start}
      budgeted={viewed.budgeted}
      activity={viewed.activity}
      available={viewed.available}
      heading={`${inView.name}: ${inView.ids.length} ${inView.ids.length === 1 ? 'category' : 'categories'}`}
    >
      {more}
    </AvailableCard>
  ) : (
    <AvailableCard
      start={month.remaining - month.budgeted - month.outflows}
      budgeted={month.budgeted}
      activity={month.outflows}
      available={month.remaining}
    >
      {more}
    </AvailableCard>
  );
  if (!targets.length)
    return (
      <Stack style={{ gap: 12, padding: '10px 14px' }}>
        {summary}
        {autoAssign}
        <div className="dd-empty dd-empty-small">
          <p>No targets this month.</p>
          <p className="why">
            Click a category’s name to give it one: how much it needs each week, month or year, or by a date.
          </p>
        </div>
        {future}
      </Stack>
    );
  return (
    <Stack style={{ gap: 12, padding: '10px 14px' }}>
      {summary}
      {autoAssign}
      {short.length > 0 && (
        <FoldCard name="Categories still short" icon="target">
          {(allShort ? short : short.slice(0, SHORT_SHOWN)).map(([id, t]) => (
            <Button key={id} variant="bare" className="dd-insp-pick" onPress={() => onPick(id)}>
              <span>{all.find((c) => c.id === id)?.name ?? 'A deleted category'}</span>
              {/* The amount alone, as Auto-Assign's above: the card's heading already says it is short. */}
              <Money amount={t.underfunded} symbol />
            </Button>
          ))}
          {short.length > SHORT_SHOWN && (
            <Button variant="bare" onPress={() => setAllShort(!allShort)}>
              {allShort ? 'Show fewer' : `Show all ${short.length}`}
            </Button>
          )}
        </FoldCard>
      )}
      {future}
    </Stack>
  );
}
