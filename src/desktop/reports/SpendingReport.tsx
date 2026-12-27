// The Spending report, laid out as YNAB's Spending Breakdown: the months and filters with Export, then a wide card
// with the total, the lens and a large ring of the largest rows in their colours, a card of findings under it, and the
// ranked list beside both (each row its name and figure over its bar and share). It is about what was spent in the months
// chosen: how that changes over time is Spending Trends'. No inspector: the page uses the desktop's whole width. Ring and
// list share one hovered and one selected row. Category, Group or Payee is a lens on one report. Everything shown is in
// the address (model/routes.ts ReportState). The figures are desktop's own report widened to the year before the range
// (engine/budget/reports/spending.ts), so the TOTAL and the Export are desktop's.
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { EntranceFigure } from './EntranceFigure';
import { type ReportEntrance, useFlip, useMotion, useReportEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { SliceTransactions, useEscapeClears } from './SliceTransactions';
import { REST, REST_LABEL, type Slice, type SlotMemory, SLOTS, SpendingRing, slotsFor } from './SpendingRing';
import { addMonths, roundAmount, UNCATEGORIZED } from '../../engine/budget/model';
import {
  arrange,
  byDay,
  datesLabel,
  daysCounted,
  type Excluded,
  excludedFrom,
  excludeRow,
  type Figure,
  figures,
  includeAll,
  includeRow,
  isLastDay,
  isRowExcluded,
  type Lens,
  type LensRow,
  lensRows,
  listKey,
  type Period,
  rangeMonths,
  type ReportChoices,
  type ReportFilter,
  type ReportItem,
  reportPresets,
  sliceLines,
  type Sort,
  stepRange,
} from '../../engine/budget/reports';
import { reportNotes } from '../../engine/words/reports';
import { useOpenBudget, useView } from '../data/context';
import { dateFormat, monthName } from '../model/months';
import { toggleReportSelection } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { Button, Chips, Icon, IconButton, Popover, Select, Stack, Text } from '../kit';
import { nearestDelta } from '../ui/reveal-sideways';

const LENSES: { id: Lens; label: string }[] = [
  { id: 'category', label: 'Categories' },
  { id: 'group', label: 'Groups' },
  { id: 'payee', label: 'Payees' },
];

export interface SpendingProps {
  state: ReportState;
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts, categories, payees), drawn in this report's bar. */
  filters: ReactNode;
  /** The Reports page's Export, drawn at the end of this report's bar. */
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

export function SpendingReport({ state, choices, filter, filters, exporter, go }: SpendingProps) {
  const open = useOpenBudget();
  const view = useView();
  const { currency } = view;
  const by: Lens = state.by ?? 'category';
  // Ranking by change is Spending Trends' now: an old address asking for it ranks by what was spent.
  const sort: Sort = state.sort === 'change' || !state.sort ? 'spent' : state.sort;
  const kind = by === 'payee' ? 'spending-by-payee' : 'spending-by-category';
  const entrance = useReportEntrance(
    'spending',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
      by,
      state.inside ?? '',
    ].join('|'),
  );
  const [moreOpen, setMoreOpen] = useState(false);
  // The row the pointer is on, in the ring or the list: the other lights it too.
  const [lit, setLit] = useState<string | null>(null);
  useEscapeClears(state.selected, () => go({ selected: undefined }, 'replace'));
  const slotMemory: SlotMemory = useRef(null);
  const histFrom = (() => {
    const back = addMonths(filter.from, -12);
    return back < choices.months[0] ? choices.months[0] : back;
  })();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, which the report reads again
  const data = useMemo(() => {
    const wide = { ...filter, from: histFrom };
    const history = open.report(kind, wide);
    const range = open.report(kind, filter);
    const items = open.reportItems(kind, wide);
    return history && range ? { history, range, items } : null;
  }, [open, view, kind, filter, histFrom]);

  // The group opened, when the report still has it: its total leaves out only its own categories.
  const opened =
    by === 'group' && state.inside && data?.range.rows.some((r) => r.key === state.inside) ? state.inside : null;
  const excluded = useMemo(
    () =>
      data &&
      excludedFrom(
        filter,
        choices,
        data.range,
        (f) => open.report(kind, f),
        (n) => roundAmount(n, currency.digits),
        opened,
      ),
    [data, filter, choices, open, kind, currency.digits, opened],
  );

  // The same months with nothing excluded, for the names and places of the rows that are.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, which the report reads again
  const whole = useMemo(
    () =>
      filter.without?.categories || filter.without?.payees
        ? open.report(kind, includeAll({ ...filter, from: histFrom }))
        : null,
    [open, view, kind, filter, histFrom],
  );
  // Set when the keyboard includes or excludes a row: the list is drawn anew, and takes the focus back.
  const refocus = useRef(false);

  if (!data) return null;
  const period: Period = {
    months: data.history.months,
    from: filter.from,
    to: filter.to,
    today: view.today,
    firstData: choices.firstData,
  };
  const all = lensRows(data.history, by);
  const inside =
    by === 'group' && state.inside ? all.find((r) => r.key === state.inside && r.children.length) : undefined;
  const rows = inside ? inside.children : all;
  const upToDay = byDay(data.items, view.today, currency.digits);
  // Only what was spent and its share are shown; the comparison figures() also works out is not.
  const allFigs = figures(all, period, 'typical', upToDay, currency);
  const figs = inside ? figures(rows, period, 'typical', upToDay, currency) : allFigs;
  const { shown, more, back } = arrange(figs.rows, sort, moreOpen);
  // Opened past 15 rows: offer to fold them back.
  const foldable = moreOpen && arrange(figs.rows, sort, false).more.length > 0;
  // Excluded rows stay in the list, greyed where they would rank, so that one click brings each back.
  const wholeRows = whole ? lensRows(whole, by) : [];
  const wholeFigs = figures(
    inside ? (wholeRows.find((r) => r.key === inside.key)?.children ?? []) : wholeRows,
    period,
    'typical',
    upToDay,
    currency,
  ).rows;
  const out = new Set(
    wholeFigs.filter((f) => f.spent !== 0 && isRowExcluded(filter, f.row, by, choices)).map((f) => f.row.key),
  );
  const counted = new Map(figs.rows.map((f) => [f.row.key, f]));
  const listed = out.size
    ? arrange(
        wholeFigs.flatMap((f) => (out.has(f.row.key) ? [f] : (counted.get(f.row.key) ?? []))),
        sort,
        true,
      )
    : null;
  const folded = new Set(more);
  // A group clicked open stays selected while its categories are listed.
  const selected =
    state.selected !== undefined
      ? (figs.rows.find((f) => f.row.key === state.selected) ??
        allFigs.rows.find((f) => f.row.key === state.selected) ??
        null)
      : null;
  const items = inside ? data.items.filter((i) => i.group === inside.key) : data.items;
  // A group row with children drills into its categories instead of replacing the list with the group's transactions.
  const showingSlice = selected !== null && !(by === 'group' && selected.row.children.length > 0);

  const select = (f: Figure | null) => {
    go({ selected: toggleReportSelection(state.selected, f?.row.key ?? null) }, 'replace');
  };
  // Excluding a row leaves it out of every figure, here and on the other reports, until it is included again.
  const exclude = (row: LensRow) =>
    go({
      without: excludeRow(filter, row, by, choices).without,
      selected: undefined,
      ...(row.key === state.inside && { inside: undefined }),
    });
  const include = () => go({ without: includeAll(filter).without, selected: undefined });
  const includeOne = (row: LensRow) =>
    go({ without: includeRow(filter, row, by, choices).without, selected: undefined });
  const drill = (f: Figure) => {
    if (by === 'group' && !inside && f.row.children.length) go({ inside: f.row.key, selected: f.row.key });
  };
  // Clicking outside a slice, row or the transaction list lets the selection go.
  const onPagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!state.selected) return;
    if (e.target instanceof Element && e.target.closest('[data-keeps-selection]')) return;
    select(null);
  };
  const noun = by === 'payee' ? 'payee' : by === 'group' && !inside ? 'group' : 'category';
  // The ring: the largest rows by what was spent, whatever the list's sort, each in its colour; the rest in grey.
  const bySpent = figs.rows.filter((f) => f.spent > 0).sort((a, b) => b.spent - a.spent);
  const slotOf = slotsFor(
    slotMemory,
    bySpent.map((f) => f.row.key),
    `${by}:${inside?.key ?? ''}`,
  );
  const restRows = bySpent.slice(SLOTS);
  const restSum = roundAmount(
    restRows.reduce((s, f) => s + f.spent, 0),
    currency.digits,
  );
  // Everything else is chosen as any slice is; with no such slice in these months, nothing is.
  const restChosen = state.selected === REST && restSum > 0;
  const accountNames = new Map(choices.accounts.map((a) => [a.id, a.name]));
  const categoryNames = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
  const linesBehind = (keys: string | string[], lens: Lens) =>
    sliceLines(keys, lens, data.items, filter, {
      account: (id) => accountNames.get(id) ?? id,
      category: (id) => (id && id !== UNCATEGORIZED ? (categoryNames.get(id) ?? id) : 'Uncategorized'),
    });
  const listName = by === 'payee' ? 'All payees' : by === 'group' ? 'All groups' : 'All categories';
  const slices: Slice[] = [
    ...bySpent
      .slice(0, SLOTS)
      .map((f) => ({ key: f.row.key, label: f.row.label, spent: f.spent, slot: slotOf.get(f.row.key) ?? 0 })),
    ...(restSum > 0 ? [{ key: REST, label: REST_LABEL, spent: restSum, slot: 0 }] : []),
  ];
  const moneyBack = roundAmount(-back.reduce((s, f) => s + f.spent, 0), currency.digits);
  const inRange = items.filter((i) => i.month >= filter.from && i.month <= filter.to);
  const largest = inRange.reduce<ReportItem | null>((m, i) => (i.amount > (m?.amount ?? 0) ? i : m), null);
  const anySpent = figs.rows.some((f) => f.spent !== 0);
  // YNAB's Most Frequent Category: the row with the most transactions in the range.
  const often = figs.rows
    .map((f) => ({
      f,
      n: inRange.filter((i) => i.amount !== 0 && (f.row.isGroup ? i.group === f.row.key : i.key === f.row.key)).length,
    }))
    .reduce<{ f: Figure; n: number } | null>((best, x) => (x.n > (best?.n ?? 0) ? x : best), null);
  // What the TOTAL counts that is not plain spending (money moved to tracking accounts): the ring's centre says it.
  const notes = reportNotes(data.range).map((note, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the notes are in a fixed order
    <p key={i}>
      {note.map((part, k) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: a note's parts are in a fixed order
        typeof part === 'string' ? <span key={k}>{part}</span> : <Money key={k} amount={part.amount} symbol />,
      )}
    </p>
  ));

  return (
    <ReportShell
      entrance={entrance}
      onPointerDown={onPagePointerDown}
      bar={<ReportBar choices={choices} filter={filter} go={go} filters={filters} exporter={exporter} />}
    >
      <div className="dd-spend-grid" data-empty={(!anySpent && !out.size) || undefined}>
        <div className="dd-spend-main">
          <section className="dd-surface dd-spend-card dd-spend-ring-card" aria-label="Spending at a glance">
            <div className="dd-spend-card-head">
              <Hero
                total={figs.total}
                moneyBack={moneyBack}
                period={period}
                entrance={entrance}
                excluded={excluded}
                onInclude={include}
              />
              {/* biome-ignore lint/a11y/useSemanticElements: a segmented control, as the budget's rows control, not a form's fieldset */}
              <div className="dd-rows-control dd-spend-lens" role="group" aria-label="List by">
                {LENSES.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={by === l.id}
                    onClick={() => l.id !== by && go({ by: l.id, inside: undefined, selected: undefined })}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>
            {slices.length > 0 && (
              <SpendingRing
                slices={slices}
                total={figs.total}
                lit={lit}
                chosen={restChosen ? REST : (selected?.row.key ?? null)}
                noun={noun}
                notes={notes.length ? notes : null}
                entrance={entrance}
                onHover={setLit}
                onSelect={(k) => {
                  const f = figs.rows.find((x) => x.row.key === k);
                  if (f) {
                    const same = state.selected === f.row.key;
                    select(f);
                    if (!same) drill(f);
                  } else if (k === REST) go({ selected: toggleReportSelection(state.selected, REST) }, 'replace');
                }}
              />
            )}
          </section>
          {anySpent && (
            <Findings
              key={entrance.run}
              total={figs.total}
              period={period}
              often={often}
              largest={largest}
              noun={noun}
              onPick={(f) => select(f)}
            />
          )}
        </div>
        {!anySpent && !out.size ? (
          <div className="dd-surface dd-spend-card dd-empty dd-empty-small">
            <p>No spending in these months.</p>
            <p className="why">
              Nothing was spent from the accounts, categories and payees chosen. More months, or All in a filter, may
              find some.
            </p>
          </div>
        ) : restChosen ? (
          <SliceTransactions
            key={REST}
            label={REST_LABEL}
            lines={linesBehind(
              restRows.map((f) => f.row.key),
              by === 'group' && inside ? 'category' : by,
            )}
            total={restSum}
            categories
            back={listName}
            onClose={() => select(null)}
          />
        ) : showingSlice && selected ? (
          <SliceTransactions
            key={selected.row.key}
            label={selected.row.label}
            lines={linesBehind(
              selected.row.key,
              by === 'payee' ? 'payee' : selected.row.isGroup ? 'group' : 'category',
            )}
            total={selected.spent}
            categories={by !== 'category'}
            back={listName}
            onClose={() => select(null)}
            onExclude={() => exclude(selected.row)}
          />
        ) : (
          <BarTable
            key={entrance.run}
            entrance={entrance}
            shown={listed ? listed.shown.filter((f) => !folded.has(f)) : shown}
            more={more}
            back={listed ? listed.back : back}
            out={out}
            refocus={refocus}
            foldable={foldable}
            total={figs.total}
            by={by}
            sort={sort}
            inside={inside}
            selected={selected}
            slotOf={slotOf}
            lit={lit}
            onHover={setLit}
            onSelect={select}
            onDrill={drill}
            onExclude={exclude}
            onInclude={includeOne}
            onUp={() => go({ inside: undefined, selected: inside?.key })}
            onSort={(s) => go({ sort: s }, 'replace')}
            onMore={() => setMoreOpen(true)}
            onFewer={() => setMoreOpen(false)}
          />
        )}
      </div>
    </ReportShell>
  );
}

/** The months, then the page's filters, with Export at its end. Shared with Spending Trends. */
export function ReportBar({
  choices,
  filter,
  go,
  filters,
  exporter,
}: {
  choices: ReportChoices;
  filter: ReportFilter;
  go: SpendingProps['go'];
  filters: ReactNode;
  exporter: ReactNode;
}) {
  const view = useView();
  const presets = useMemo(() => reportPresets(choices.months, view.today), [choices.months, view.today]);
  const trigger = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const range = { from: filter.from, to: filter.to };
  const prev = stepRange(range, -1, choices.months);
  const next = stepRange(range, 1, choices.months);
  const setMonths = (m: { from: string; to: string }) => go({ months: m, selected: undefined });
  // p and n step the months: off while typing or in a menu.
  const keys = useRef({ prev, next, setMonths });
  keys.current = { prev, next, setMonths };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.closest(
          'input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]',
        ) ||
          t.isContentEditable)
      )
        return;
      const k = keys.current;
      if (e.key === 'p' && k.prev) k.setMonths(k.prev);
      else if (e.key === 'n' && k.next) k.setMonths(k.next);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="dd-spend-bar">
      {/* biome-ignore lint/a11y/useSemanticElements: three buttons named together, not a form's fieldset */}
      <div className="dd-period" role="group" aria-label="Months">
        <Button
          variant="normal"
          className="dd-bar-button dd-period-step"
          aria-label="Previous months (P)"
          isDisabled={!prev}
          onPress={() => prev && setMonths(prev)}
        >
          <Icon name="chevron-left" size={14} className="dd-mirror" />
        </Button>
        <Button
          ref={trigger}
          variant="normal"
          className="dd-filter-menu"
          aria-haspopup="dialog"
          aria-expanded={picking}
          onPress={() => setPicking(true)}
          aria-label={`Months: ${datesLabel(range, presets, view.currency.dates)}`}
        >
          <span className="dd-filter-label">
            <bdi>{datesLabel(range, presets, view.currency.dates)}</bdi>
          </span>
          <Icon name="caret" size={8} />
        </Button>
        <Button
          variant="normal"
          className="dd-bar-button dd-period-step"
          aria-label="Next months (N)"
          isDisabled={!next}
          onPress={() => next && setMonths(next)}
        >
          <Icon name="chevron-right" size={14} className="dd-mirror" />
        </Button>
        <Popover
          triggerRef={trigger}
          isOpen={picking}
          onOpenChange={setPicking}
          placement="bottom start"
          style={{ padding: 10, width: 240 }}
        >
          <div className="dd-preset-chips">
            <Chips
              label="Quick choices"
              value={presets.find((p) => p.from === filter.from && p.to === filter.to)?.label ?? null}
              onChange={(label) => {
                const p = presets.find((x) => x.label === label);
                if (p) {
                  setMonths({ from: p.from, to: p.to });
                  setPicking(false);
                }
              }}
              onClear={() => setPicking(false)}
              options={presets.map((p) => ({ id: p.label, label: p.label }))}
            />
          </div>
          <Stack style={{ gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--d-line)' }}>
            <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ width: 36, color: 'var(--d-muted)' }}>From</Text>
              <Select
                aria-label="From"
                options={choices.months.map((m) => [m, monthName(m, view.currency.dates)] as const)}
                value={filter.from}
                onChange={(from) => setMonths({ from, to: from > filter.to ? from : filter.to })}
                style={{ flex: 1 }}
              />
            </Stack>
            <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ width: 36, color: 'var(--d-muted)' }}>To</Text>
              <Select
                aria-label="To"
                options={choices.months.map((m) => [m, monthName(m, view.currency.dates)] as const)}
                value={filter.to}
                onChange={(to) => setMonths({ to, from: to < filter.from ? to : filter.from })}
                style={{ flex: 1 }}
              />
            </Stack>
          </Stack>
        </Popover>
      </div>
      <span className="dd-spend-bar-rule" aria-hidden="true" />
      {filters}
      <span style={{ flex: 1 }} aria-hidden="true" />
      {exporter}
    </div>
  );
}

/** Through which day a month still going is counted: "to Nov 12", or nothing for whole months. */
function soFar(p: Period, dates: string): string {
  const now = p.today.slice(0, 7);
  if (!rangeMonths(p).counted.includes(now) || isLastDay(p.today)) return '';
  const [y, m, d] = p.today.split('-').map(Number);
  return ` to ${dateFormat(dates.replace('_', '-'), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d))}`;
}

/** The card's head, as YNAB's: what was spent, counting up to its figure, and the money back the TOTAL is after. */
function Hero({
  total,
  moneyBack,
  period,
  entrance,
  excluded,
  onInclude,
}: {
  total: number;
  moneyBack: number;
  period: Period;
  entrance: ReportEntrance;
  excluded: Excluded | null;
  onInclude: () => void;
}) {
  const { currency } = useView();
  return (
    <div className="dd-spend-hero">
      <span className="dd-spend-hero-label">
        Total spending
        {soFar(period, currency.dates)}
      </span>
      <span className="dd-spend-hero-figure">
        <EntranceFigure value={total} entrance={entrance} format={(n) => <Money amount={n} symbol />} />
      </span>
      {moneyBack > 0 && (
        <span className="dd-spend-hero-line">
          After <Money amount={moneyBack} symbol /> money back
        </span>
      )}
      {excluded && (
        <span className="dd-spend-hero-line">
          Excludes <bdi>{excluded.names}</bdi> <Money amount={excluded.amount} symbol />{' '}
          <span className="dd-spend-line-end">
            ·{' '}
            <Button variant="bare" className="dd-link dd-spend-line-link" onPress={onInclude}>
              {excluded.count > 1 ? 'Include all' : 'Include'}
            </Button>
          </span>
        </span>
      )}
    </div>
  );
}

/** The findings card under the ring, as YNAB's: a month and a day on average, the row most often spent in, and the
 * largest transaction. */
function Findings({
  total,
  period,
  often,
  largest,
  noun,
  onPick,
}: {
  total: number;
  period: Period;
  often: { f: Figure; n: number } | null;
  largest: ReportItem | null;
  noun: string;
  onPick: (f: Figure) => void;
}) {
  const { currency } = useView();
  const days = daysCounted(period);
  const counted = rangeMonths(period).counted.length;
  const per = (n: number) => Math.round((total / n) * 10 ** currency.digits) / 10 ** currency.digits;
  return (
    <section className="dd-surface dd-spend-card dd-spend-findings-card" aria-label="Findings">
      <dl className="dd-spend-findings">
        {counted > 0 && (
          <div>
            <dt>Average a month</dt>
            <dd>
              <Money amount={per(counted)} symbol />
              <span className="dd-spend-finding-sub">
                over {counted} {counted === 1 ? 'month' : 'months'}
              </span>
            </dd>
          </div>
        )}
        {days > 0 && (
          <div>
            <dt>Average a day</dt>
            <dd>
              <Money amount={per(days)} symbol />
              <span className="dd-spend-finding-sub">
                over {days} {days === 1 ? 'day' : 'days'}
              </span>
            </dd>
          </div>
        )}
        {often && (
          <div>
            <dt>Most frequent {noun}</dt>
            <dd>
              <Button
                variant="bare"
                className="dd-spend-finding-link"
                onPress={() => onPick(often.f)}
                data-keeps-selection
              >
                <span className="dd-ellipsis">{often.f.row.label}</span>
              </Button>
              <span className="dd-spend-finding-sub">
                {often.n} {often.n === 1 ? 'transaction' : 'transactions'}
              </span>
            </dd>
          </div>
        )}
        {largest && (
          <div>
            <dt>Largest outflow</dt>
            <dd>
              <span className="dd-ellipsis">{largest.payee ?? '(no payee)'}</span>
              <span className="dd-spend-finding-sub">
                <Money amount={largest.amount} symbol />
              </span>
            </dd>
          </div>
        )}
      </dl>
    </section>
  );
}

/** A share: "33%", "4.2%", "<0.1%". */
export function shareWords(share: number): string {
  const pct = share * 100;
  if (pct > 0 && pct < 0.1) return '<0.1%';
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

/**
 * The ranked list beside the ring, as YNAB lists it: each row its name and figure, over a bar in its ring colour and its
 * share. Hover lights the row's arc; a row selects it (and drills into a group); the arrow keys walk it.
 */
function BarTable({
  entrance,
  shown,
  more,
  back,
  out,
  refocus,
  foldable,
  total,
  by,
  sort,
  inside,
  selected,
  slotOf,
  lit,
  onHover,
  onSelect,
  onDrill,
  onExclude,
  onInclude,
  onUp,
  onSort,
  onMore,
  onFewer,
}: {
  entrance: ReportEntrance;
  shown: Figure[];
  more: Figure[];
  back: Figure[];
  /** The rows of `shown` and `back` that are excluded: greyed, a name alone. */
  out: Set<string>;
  refocus: { current: boolean };
  foldable: boolean;
  total: number;
  by: Lens;
  sort: Sort;
  inside: LensRow | undefined;
  selected: Figure | null;
  /** Each coloured row's slot; a row without one is drawn in the rest's grey. */
  slotOf: Map<string, number>;
  lit: string | null;
  onHover: (key: string | null) => void;
  onSelect: (f: Figure | null) => void;
  onDrill: (f: Figure) => void;
  onExclude: (row: LensRow) => void;
  onInclude: (row: LensRow) => void;
  onUp: () => void;
  onSort: (s: Sort) => void;
  onMore: () => void;
  onFewer: () => void;
}) {
  const { currency } = useView();
  const { speed } = useMotion();
  const isIn = (f: Figure) => !out.has(f.row.key);
  const rows = [...shown, ...back].filter(isIn);
  const scale = Math.max(...shown.filter(isIn).map((f) => f.spent), ...more.map((f) => f.spent), 0) || 1;
  const moreSum = roundAmount(
    more.reduce((s, f) => s + f.spent, 0),
    currency.digits,
  );
  const flip = useFlip<HTMLTableSectionElement>(320 * speed, shown.map((f) => f.row.key).join());
  const grid = useRef<HTMLTableElement>(null);
  useEffect(() => {
    if (refocus.current) grid.current?.focus({ preventScroll: true });
    refocus.current = false;
  }, [refocus]);
  const at = selected ? rows.indexOf(selected) : -1;
  const onKey = (e: React.KeyboardEvent) => {
    const step = (k: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, (at < 0 ? (k > 0 ? -1 : rows.length) : at) + k))];
      if (next && next !== selected) onSelect(next);
    };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if ((e.key === 'ArrowRight' || e.key === 'Enter') && selected) onDrill(selected);
    else if ((e.key === 'ArrowLeft' || e.key === 'Backspace') && inside) onUp();
    else if (e.key === 'Escape' && selected) onSelect(null);
    else return;
    e.preventDefault();
  };
  // Bring the selected row into view only when the selection changes: hovering a row re-renders this table, and
  // scrolling under a still pointer hovers row after row, which used to call scrollIntoView and pull the page back to
  // the selection. The sticky bar covers the top of the scroller, so the visible room starts below it.
  const selectedKey = selected?.row.key ?? null;
  const activeKey = selected && rows.includes(selected) ? selectedKey : null;
  useEffect(() => {
    if (!selectedKey) return;
    const row = document.getElementById(rowId(selectedKey));
    const page = row?.closest('.dd-spend-page');
    if (!row || !(page instanceof HTMLElement)) return;
    const bar = page.querySelector('.dd-spend-bar');
    const box = page.getBoundingClientRect();
    const top = bar instanceof HTMLElement ? bar.getBoundingClientRect().bottom : box.top + page.clientTop;
    const bottom = box.top + page.clientTop + page.clientHeight;
    const r = row.getBoundingClientRect();
    const delta = nearestDelta(r.top, r.bottom, top, bottom);
    if (delta) page.scrollTop += delta;
  }, [selectedKey]);
  // The bar and its share on one line, the bar on one scale for every row and the share just past its end.
  const barLine = (slot: number, spent: number, share: string | null) => (
    <span className="dd-spend-barline">
      <span
        className="dd-spend-bar-fill"
        data-slot={slot}
        aria-hidden="true"
        style={{ '--r': Math.max(0, spent) / scale } as React.CSSProperties}
      />
      {share && <span className="dd-share">{share}</span>}
    </span>
  );
  const outLine = (f: Figure) => (
    <tr key={f.row.key} data-flip={f.row.key} className="dd-spend-out" onMouseEnter={() => onHover(null)}>
      <td className="dd-spend-name">
        <span className="dd-spend-row-head">
          <span className="dd-spend-label">{f.row.label}</span>
          {/* In the tab order, unlike Exclude: an excluded row has no page of its own to be included from. */}
          <button
            type="button"
            className="dd-spend-exclude"
            aria-label={`Include ${f.row.label}`}
            title="Include"
            onClick={(e) => {
              refocus.current = e.detail === 0;
              onInclude(f.row);
            }}
          >
            <Icon name="eye" size={16} />
          </button>
        </span>
      </td>
    </tr>
  );
  const line = (f: Figure) =>
    out.has(f.row.key) ? (
      outLine(f)
    ) : (
      <tr
        key={f.row.key}
        id={rowId(f.row.key)}
        data-flip={f.row.key}
        data-keeps-selection
        aria-selected={f === selected}
        className={f === selected ? 'selected' : undefined}
        data-lit={f.row.key === lit || undefined}
        onMouseEnter={() => onHover(f.share === null ? null : f.row.key)}
        onClick={() => {
          if (f === selected) onSelect(null);
          else {
            onSelect(f);
            onDrill(f);
          }
        }}
      >
        <td className="dd-spend-name">
          <span className="dd-spend-row-head">
            <span className="dd-spend-label">
              {f.row.label}
              {by === 'group' && !inside && f.row.children.length > 0 && (
                <span className="dd-drill" aria-hidden="true">
                  {' '}
                  ›
                </span>
              )}
            </span>
            {/* The list is one tab stop: the keyboard excludes a row from its own page or its group's, once chosen. */}
            <button
              type="button"
              tabIndex={-1}
              className="dd-spend-exclude"
              aria-label={`Exclude ${f.row.label}`}
              title="Exclude"
              onClick={(e) => {
                e.stopPropagation();
                onExclude(f.row);
              }}
            >
              <Icon name="eye-off" size={16} />
            </button>
            <span className="dd-spend-figure">
              {f.share === null ? (
                <span className="dd-back">
                  +<Money amount={-f.spent} symbol />
                </span>
              ) : f.spent === 0 ? (
                <span className="dd-muted">
                  <Money amount={0} symbol />
                </span>
              ) : (
                <EntranceFigure value={f.spent} entrance={entrance} format={(n) => <Money amount={n} symbol />} />
              )}
            </span>
          </span>
          {f.share !== null && f.spent > 0 && barLine(slotOf.get(f.row.key) ?? 0, f.spent, shareWords(f.share))}
        </td>
      </tr>
    );
  return (
    <section className="dd-surface dd-spend-card dd-spend-table" aria-label="Spending, ranked">
      {inside && (
        <nav className="dd-crumbs" aria-label="Drilled into">
          <Button variant="bare" className="dd-link" onPress={onUp}>
            All spending
          </Button>
          <span aria-hidden="true"> › </span>
          <span aria-current="page">{inside.label}</span>
          <IconButton
            icon="eye-off"
            size={16}
            label={`Exclude ${inside.label}`}
            title="Exclude"
            className="dd-spend-crumb-end"
            onPress={() => onExclude(inside)}
          />
        </nav>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a grid of rows the arrow keys move through, one tab stop */}
      <table
        ref={grid}
        role="grid"
        tabIndex={0}
        aria-label="Spending"
        aria-activedescendant={activeKey ? rowId(activeKey) : undefined}
        onKeyDown={onKey}
      >
        <thead>
          <tr>
            <th
              aria-sort={
                sort === 'name' ? 'ascending' : sort === 'order' ? 'other' : sort === 'spent' ? 'descending' : undefined
              }
            >
              <span className="dd-spend-row-head">
                <span className="dd-spend-heads">
                  <button type="button" className="dd-sort" onClick={() => onSort(sort === 'name' ? 'spent' : 'name')}>
                    {by === 'payee' ? 'Payees' : inside || by === 'category' ? 'Categories' : 'Groups'}
                  </button>
                  <button
                    type="button"
                    className="dd-sort dd-spend-order"
                    aria-pressed={sort === 'order'}
                    onClick={() => onSort(sort === 'order' ? 'spent' : 'order')}
                  >
                    Budget order
                  </button>
                </span>
                <button type="button" className="dd-sort" onClick={() => onSort('spent')}>
                  Total spending
                </button>
              </span>
            </th>
          </tr>
        </thead>
        <tbody ref={flip} onMouseLeave={() => onHover(null)}>
          {shown.map(line)}
          {more.length > 0 && (
            <tr
              className="dd-more"
              onClick={onMore}
              onMouseEnter={() => onHover(REST)}
              data-lit={lit === REST || undefined}
            >
              <td className="dd-spend-name">
                <span className="dd-spend-row-head">
                  <span className="dd-spend-label">
                    <Button variant="bare" className="dd-link" onPress={onMore}>
                      {more.length} more
                    </Button>
                  </span>
                  <span className="dd-spend-figure">
                    <Money amount={moreSum} symbol />
                  </span>
                </span>
                {barLine(0, moreSum, total > 0 ? shareWords(moreSum / total) : null)}
              </td>
            </tr>
          )}
          {foldable && (
            <tr className="dd-more dd-spend-fold" onClick={onFewer}>
              <td className="dd-spend-name">
                <Button variant="bare" className="dd-link" onPress={onFewer}>
                  Show fewer
                </Button>
              </td>
            </tr>
          )}
        </tbody>
        {back.length > 0 && (
          <tbody>
            <tr className="dd-spend-section">
              <th scope="colgroup">
                Money back <span className="dd-muted">· refunds beyond what was spent, taken off the total</span>
              </th>
            </tr>
            {back.map((f) => line(f))}
          </tbody>
        )}
        <tfoot>
          <tr>
            <td className="dd-spend-name">
              <span className="dd-spend-row-head">
                <span>{inside ? `Total ${inside.label}` : 'Total'}</span>
                <span className="dd-spend-figure">
                  <Money amount={total} symbol />
                </span>
              </span>
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}

const rowId = (key: string) => `dd-spend-${encodeURIComponent(key)}`;
