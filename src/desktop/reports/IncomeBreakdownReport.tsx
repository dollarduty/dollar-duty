// Income Breakdown, laid out as Toolkit for YNAB's report in the restyled reports' page: the shared report bar with the
// filters and Export, then a card with the range's totals over a Sankey of income payees and positive categories into
// Budget, Budget into master categories and their subcategories, and Net loss or Net gain where income and spending
// differ. Hovering a node or flow highlights what it connects, and pressing one lists its transactions under the chart; Display toggles the flows and keeps its choices in this
// browser. The figures and the graph are the engine's Income v. Expense report read by model/income-breakdown.ts; this
// only draws it. No inspector: the page uses the desktop's whole width.
import { type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  INCOME_SOURCES,
  linesOf,
  listKey,
  type Report,
  type ReportChoices,
  type ReportFilter,
} from '../../engine/budget/reports';
import { UNCATEGORIZED } from '../../engine/budget/model';
import { reportNotes } from '../../engine/words/reports';
import { recalledOr, remember } from '../data/choices';
import { useOpenBudget, useView } from '../data/context';
import { Button, Icon, Popover, Stack } from '../kit';
import {
  type BreakdownLink,
  type BreakdownNode,
  INCOME_BREAKDOWN_DEFAULTS,
  type IncomeBreakdownOptions,
  incomeBreakdown,
  itemsBehind,
  layoutIncomeBreakdown,
  nodeOfLink,
} from '../model/income-breakdown';
import { percentWords, toggleReportSelection } from '../model/reports';
import type { ReportState } from '../model/routes';
import { Money } from '../ui/Money';
import { EntranceFigure } from './EntranceFigure';
import { useReportEntrance } from './motion';
import { ReportShell } from './ReportShell';
import { SheenDefs, sheenFill, sheenUid } from './Sheen';
import { SliceTransactions, useBroughtIntoView, useEscapeClears } from './SliceTransactions';
import { ReportBar } from './SpendingReport';
import { type SlotMemory, slotsFor } from './SpendingRing';
import { useRtl } from './TrendsReport';

export interface IncomeBreakdownProps {
  state: ReportState;
  report: Report;
  choices: ReportChoices;
  filter: ReportFilter;
  /** The Reports page's filters (accounts, categories, payees), drawn in this report's bar. */
  filters: ReactNode;
  /** The Reports page's Export, drawn at the end of this report's bar. */
  exporter: ReactNode;
  go: (next: Partial<ReportState>, how?: 'push' | 'replace') => void;
}

const OPTION_KEYS: Record<keyof IncomeBreakdownOptions, string> = {
  showIncome: 'dd.desktop.incomeBreakdown.showIncome',
  showExpense: 'dd.desktop.incomeBreakdown.showExpense',
  showSubcategories: 'dd.desktop.incomeBreakdown.showSubcategories',
  showNet: 'dd.desktop.incomeBreakdown.showNet',
  groupPositive: 'dd.desktop.incomeBreakdown.groupPositive',
};

const trim = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(0, n - 1))}…` : s);

const IB_COLORS = {
  s0: 'var(--dd-s0)',
  s1: 'var(--dd-s1)',
  s2: 'var(--dd-s2)',
  s3: 'var(--dd-s3)',
  s4: 'var(--dd-s4)',
  s5: 'var(--dd-s5)',
  s6: 'var(--dd-s6)',
  s7: 'var(--dd-s7)',
  inflow: 'var(--d-inflow)',
  neg: 'var(--d-neg-text)',
  budget: 'var(--d-text-2)',
  viz1: 'var(--d-viz-1)',
};
const ibColorKey = (kind: BreakdownNode['kind'], slot: number | undefined) => {
  if (kind === 'income' || kind === 'positive' || kind === 'gain') return 'inflow';
  if (kind === 'loss') return 'neg';
  if (kind === 'budget') return 'budget';
  return slot === undefined ? 'viz1' : `s${slot}`;
};

/** The chart's own width, measured before paint and kept current as the page resizes. */
function useWidth(): [number, (el: HTMLDivElement | null) => void] {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!el) return;
    const read = () => setWidth(Math.max(0, Math.floor(el.clientWidth)));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el, { box: 'content-box' });
    return () => observer.disconnect();
  }, [el]);
  return [width, setEl];
}

export function IncomeBreakdownReport({ state, report, choices, filter, filters, exporter, go }: IncomeBreakdownProps) {
  const open = useOpenBudget();
  const view = useView();
  const { currency } = view;
  const rtl = useRtl();
  const uid = sheenUid(useId());
  const [options, setOptions] = useState<IncomeBreakdownOptions>(() => ({
    showIncome: recalledOr(OPTION_KEYS.showIncome, INCOME_BREAKDOWN_DEFAULTS.showIncome),
    showExpense: recalledOr(OPTION_KEYS.showExpense, INCOME_BREAKDOWN_DEFAULTS.showExpense),
    showSubcategories: recalledOr(OPTION_KEYS.showSubcategories, INCOME_BREAKDOWN_DEFAULTS.showSubcategories),
    showNet: recalledOr(OPTION_KEYS.showNet, INCOME_BREAKDOWN_DEFAULTS.showNet),
    groupPositive: recalledOr(OPTION_KEYS.groupPositive, INCOME_BREAKDOWN_DEFAULTS.groupPositive),
  }));
  const changeOptions = (patch: Partial<IncomeBreakdownOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    for (const k of Object.keys(patch) as (keyof IncomeBreakdownOptions)[]) remember(OPTION_KEYS[k], next[k]);
  };
  const entrance = useReportEntrance(
    'income-breakdown',
    [
      filter.from,
      filter.to,
      listKey(filter, 'accounts'),
      listKey(filter, 'categories'),
      listKey(filter, 'payees'),
      options.showIncome,
      options.showExpense,
      options.showSubcategories,
      options.showNet,
      options.groupPositive,
    ].join('|'),
  );
  const graph = useMemo(() => incomeBreakdown(report, options, currency.digits), [report, options, currency.digits]);
  const [width, chartEl] = useWidth();
  const layout = useMemo(
    () => (width > 0 && graph.links.length ? layoutIncomeBreakdown(graph, width, rtl) : null),
    [graph, width, rtl],
  );
  const slotMemory: SlotMemory = useRef(null);
  const slotOf = slotsFor(
    slotMemory,
    graph.nodes.filter((n) => n.kind === 'expense').map((n) => n.categoryKey ?? n.id),
    'income-breakdown',
  );
  const slotFor = (key: string | undefined): number | undefined =>
    key === undefined ? undefined : (slotOf.get(key) ?? 0);

  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ type: 'node' | 'link'; id: string; x: number; y: number } | null>(null);
  const point = (e: React.MouseEvent) => {
    const box = svgRef.current?.getBoundingClientRect();
    return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) };
  };
  const enter = (e: React.MouseEvent, type: 'node' | 'link', id: string) => setHover({ type, id, ...point(e) });
  const move = (e: React.MouseEvent) => {
    const p = point(e);
    setHover((was) => (was ? { ...was, ...p } : was));
  };
  // What is pressed: a payee, a category or a group, by the rows it stands for. Budget and Net have no transactions of
  // their own. The address may name one the graph no longer has (a filter, a Display choice): then nothing is.
  const chosen = state.selected === undefined ? undefined : graph.nodes.find((n) => n.pick === state.selected);
  const select = (pick: string | null) => go({ selected: toggleReportSelection(state.selected, pick) }, 'replace');
  useEscapeClears(state.selected, () => select(null));
  const pickOf = (id: string) => graph.nodes.find((n) => n.id === id)?.pick;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, whose items are read again
  const items = useMemo(
    () => (chosen ? open.reportItems('income-expense', filter) : []),
    [open, view, filter, chosen === undefined],
  );
  const lines = useMemo(() => {
    if (!chosen) return [];
    const accounts = new Map(choices.accounts.map((a) => [a.id, a.name]));
    const categories = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
    return linesOf(itemsBehind(chosen, items), {
      account: (id) => accounts.get(id) ?? id,
      category: (id) => (id && id !== UNCATEGORIZED ? (categories.get(id) ?? id) : 'Uncategorized'),
    });
  }, [chosen, items, choices]);
  const panel = useBroughtIntoView(chosen?.pick);

  // What is lit: what the pointer is on, else what is pressed.
  const focus = hover ?? (chosen ? { type: 'node' as const, id: chosen.id } : null);
  const focusKey = focus && `${focus.type}:${focus.id}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: focusKey stands for focus, which is a new object every time
  const connected = useMemo(() => {
    if (!focus || !layout) return null;
    if (focus.type === 'node') {
      const links = layout.links.filter((l) => l.source === focus.id || l.target === focus.id);
      return {
        links: new Set(links.map((l) => l.id)),
        nodes: new Set([focus.id, ...links.flatMap((l) => [l.source, l.target])]),
      };
    }
    const link = layout.links.find((l) => l.id === focus.id);
    return link ? { links: new Set([link.id]), nodes: new Set([link.source, link.target]) } : null;
  }, [focusKey, layout]);

  const notes = reportNotes(report);
  const empty = report.months.length === 0;
  const labelOf = (node: BreakdownNode, maxWidth: number) => trim(node.name, Math.max(4, Math.floor(maxWidth / 6.6)));

  let tip: ReactNode = null;
  if (hover && layout) {
    const left = Math.max(100, Math.min(hover.x, Math.max(100, layout.width - 100)));
    const below = hover.y < 84;
    if (hover.type === 'node') {
      const node = layout.nodes.find((n) => n.id === hover.id);
      if (node)
        tip = (
          <div className="dd-trends-tip dd-tip-over" data-below={below || undefined} style={{ left, top: hover.y }}>
            <span className="dd-trends-tip-title">{node.name}</span>
            <strong className="dd-trends-tip-figure">
              <Money amount={node.value} symbol />
            </strong>
          </div>
        );
    } else {
      const link = layout.links.find((l: BreakdownLink) => l.id === hover.id);
      const source = link ? layout.nodes.find((n) => n.id === link.source) : undefined;
      const target = link ? layout.nodes.find((n) => n.id === link.target) : undefined;
      if (link && source && target)
        tip = (
          <div className="dd-trends-tip dd-tip-over" data-below={below || undefined} style={{ left, top: hover.y }}>
            <span className="dd-trends-tip-title">
              {source.name}{' '}
              <span className="dd-ib-arrow dd-mirror" aria-hidden="true">
                →
              </span>{' '}
              {target.name}
            </span>
            <strong className="dd-trends-tip-figure">
              <Money amount={link.value} symbol />
            </strong>
            <em className="dd-trends-tip-share">
              <span className="dd-pct">{percentWords(link.share * 100, currency.dates)}</span> of{' '}
              {link.shareOf === 'income' ? 'income' : 'spending'}
            </em>
          </div>
        );
    }
  }

  return (
    <ReportShell
      entrance={entrance}
      onPointerDown={(e) => {
        // Outside a flow, a node and the list, a press lets the selection go, as on Spending Breakdown.
        if (
          state.selected !== undefined &&
          !(e.target instanceof Element && e.target.closest('[data-keeps-selection]'))
        )
          select(null);
      }}
      bar={
        <ReportBar
          choices={choices}
          filter={filter}
          go={go}
          filters={
            <>
              {filters}
              <OptionsMenu options={options} onChange={changeOptions} />
            </>
          }
          exporter={exporter}
        />
      }
    >
      {empty ? (
        <div className="dd-surface dd-empty dd-empty-small">
          <p>No months in this report.</p>
          <p className="why">
            Nothing is recorded between the months chosen for the accounts chosen. The filters only choose what is
            reported; no figure changes.
          </p>
          <Button
            onPress={() =>
              go({
                months: undefined,
                accounts: undefined,
                categories: undefined,
                payees: undefined,
                without: undefined,
                selected: undefined,
                inside: undefined,
              })
            }
          >
            Reset the filters
          </Button>
        </div>
      ) : (
        <div className="dd-ib">
          <section className="dd-surface dd-ib-card" aria-label="Income breakdown chart">
            <div className="dd-ib-head">
              <div className="dd-ib-stat">
                <span className="dd-ib-stat-label">Income</span>
                <span className="dd-ib-stat-value">
                  <EntranceFigure
                    value={graph.totalIncome}
                    entrance={entrance}
                    format={(n) => <Money amount={n} symbol />}
                  />
                </span>
              </div>
              <div className="dd-ib-stat">
                <span className="dd-ib-stat-label">Spending</span>
                <span className="dd-ib-stat-value">
                  <EntranceFigure
                    value={graph.totalExpense}
                    entrance={entrance}
                    format={(n) => <Money amount={n} symbol />}
                  />
                </span>
              </div>
              <div className="dd-ib-stat">
                <span className="dd-ib-stat-label">Net</span>
                <span className="dd-ib-stat-value">
                  <EntranceFigure
                    value={graph.net}
                    entrance={entrance}
                    format={(n) => <Money amount={n} symbol colored />}
                  />
                </span>
              </div>
            </div>
            <div className="dd-ib-chart" ref={chartEl}>
              {layout && layout.links.length > 0 ? (
                // biome-ignore lint/a11y/useSemanticElements: a drawing of buttons named together, not a form's fieldset
                <svg
                  key={entrance.run}
                  ref={svgRef}
                  width="100%"
                  height={layout.height}
                  role="group"
                  aria-label={`Income breakdown: ${currency.format(graph.totalIncome)} income, ${currency.format(graph.totalExpense)} spending, net ${currency.format(graph.net)}.`}
                  data-dim={focus ? '' : undefined}
                  onMouseLeave={() => setHover(null)}
                >
                  <SheenDefs uid={uid} colors={IB_COLORS} />
                  <g className="dd-ib-links">
                    {layout.links.map((link) => (
                      // biome-ignore lint/a11y/noStaticElementInteractions: a flow is the mouse's larger target for its node, which is a button and takes the keyboard
                      <path
                        key={link.id}
                        className="dd-ib-link"
                        data-link={link.id}
                        data-kind={link.kind}
                        data-slot={slotFor(link.categoryKey)}
                        data-connected={connected?.links.has(link.id) || undefined}
                        data-lit={(hover?.type === 'link' && hover.id === link.id) || undefined}
                        data-keeps-selection={pickOf(nodeOfLink(link)) ? '' : undefined}
                        onClick={() => {
                          const pick = pickOf(nodeOfLink(link));
                          if (pick) select(pick);
                        }}
                        fill={sheenFill(uid, ibColorKey(link.kind, slotFor(link.categoryKey)))}
                        d={link.d}
                        onMouseEnter={(e) => enter(e, 'link', link.id)}
                        onMouseMove={move}
                        onMouseLeave={() => setHover(null)}
                      />
                    ))}
                  </g>
                  <g className="dd-ib-nodes">
                    {layout.nodes.map((node) => (
                      // biome-ignore lint/a11y/noStaticElementInteractions: a button when there are transactions behind it
                      <g
                        key={node.id}
                        className="dd-ib-node"
                        data-node={node.id}
                        data-connected={connected?.nodes.has(node.id) || undefined}
                        data-lit={(focus?.type === 'node' && focus.id === node.id) || undefined}
                        {...(node.pick && {
                          role: 'button',
                          tabIndex: 0,
                          'aria-pressed': node.pick === state.selected,
                          'aria-label': `${node.name} ${currency.format(node.value)}, show transactions`,
                          'data-keeps-selection': '',
                          onClick: () => select(node.pick ?? null),
                          onKeyDown: (e: KeyboardEvent) => {
                            if (e.key !== 'Enter' && e.key !== ' ') return;
                            e.preventDefault();
                            select(node.pick ?? null);
                          },
                        })}
                        onMouseEnter={(e) => enter(e, 'node', node.id)}
                        onMouseMove={move}
                        onMouseLeave={() => setHover(null)}
                      >
                        <rect
                          className="dd-ib-node-bar"
                          data-kind={node.kind}
                          data-slot={slotFor(node.categoryKey)}
                          fill={sheenFill(uid, ibColorKey(node.kind, slotFor(node.categoryKey)))}
                          x={node.x}
                          y={node.y}
                          width={node.width}
                          height={node.height}
                          rx={3}
                        />
                        <text
                          className="dd-ib-node-name"
                          x={node.label.x}
                          y={node.label.y1}
                          textAnchor={node.label.anchor}
                        >
                          {labelOf(node, node.label.maxWidth)}
                        </text>
                        <text
                          className="dd-ib-node-value money"
                          x={node.label.x}
                          y={node.label.y2}
                          textAnchor={node.label.anchor}
                        >
                          {`\u2066${currency.format(node.value)}\u2069`}
                        </text>
                      </g>
                    ))}
                  </g>
                </svg>
              ) : (
                <div className="dd-empty dd-empty-small">
                  <p>No flows to show.</p>
                  <p className="why">
                    Nothing came in or went out in these months, or the flows chosen in Display are hidden. Widen the
                    months or filters, or turn a flow back on.
                  </p>
                </div>
              )}
              {tip}
            </div>
            {notes.length > 0 && (
              <div className="dd-trends-notes">
                {notes.map((note, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the notes are in a fixed order
                  <p key={i} className="dd-report-note dd-trends-note">
                    {note.map((part, k) =>
                      // biome-ignore lint/suspicious/noArrayIndexKey: a note's parts are in a fixed order
                      typeof part === 'string' ? (
                        <span key={k}>{part}</span>
                      ) : (
                        <Money key={k} amount={part.amount} symbol />
                      ),
                    )}
                  </p>
                ))}
              </div>
            )}
          </section>
          {chosen && (
            <SliceTransactions
              key={chosen.pick}
              panel={panel}
              label={chosen.name}
              lines={lines}
              total={chosen.value}
              categories={
                (chosen.rows?.length !== 1 || chosen.rows[0].key === undefined) &&
                chosen.rows?.[0]?.group !== INCOME_SOURCES
              }
              onClose={() => select(null)}
            />
          )}
        </div>
      )}
    </ReportShell>
  );
}

/** The Display menu: Toolkit's five Income Breakdown toggles, in the report bar's filter-menu look. */
function OptionsMenu({
  options,
  onChange,
}: {
  options: IncomeBreakdownOptions;
  onChange: (patch: Partial<IncomeBreakdownOptions>) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const keys = Object.keys(INCOME_BREAKDOWN_DEFAULTS) as (keyof IncomeBreakdownOptions)[];
  const changed = keys.some((k) => options[k] !== INCOME_BREAKDOWN_DEFAULTS[k]);
  const toggle = (key: keyof IncomeBreakdownOptions, label: string, disabled = false) => (
    <label style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
      <input
        type="checkbox"
        checked={options[key]}
        disabled={disabled}
        onChange={(e) => onChange({ [key]: e.currentTarget.checked })}
      />
      {label}
    </label>
  );
  return (
    <>
      <Button
        ref={trigger}
        variant="normal"
        className="dd-filter-menu"
        data-on={changed || undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPress={() => setOpen(true)}
      >
        <span className="dd-filter-label">
          <bdi>Display</bdi>
        </span>
        <Icon name="caret" size={8} />
      </Button>
      <Popover
        triggerRef={trigger}
        isOpen={open}
        onOpenChange={setOpen}
        placement="bottom start"
        style={{ padding: 10, minWidth: 220 }}
      >
        <Stack className="dd-ib-options" style={{ gap: 8, flexShrink: 0 }}>
          {toggle('showIncome', 'Show income')}
          {toggle('showExpense', 'Show expenses')}
          {toggle('showSubcategories', 'Show subcategories', !options.showExpense)}
          {toggle('showNet', 'Show net gain/loss')}
          {toggle('groupPositive', 'Group positive categories')}
        </Stack>
      </Popover>
    </>
  );
}
