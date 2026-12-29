// Income Breakdown, laid out as Toolkit for YNAB's report in the restyled reports' page: the shared report bar with the
// filters and Export, then a card with the range's totals over a Sankey of income payees and positive categories into
// Budget, Budget into master categories, and Net loss or Net gain where income and spending differ. Hovering a node or
// flow highlights what it connects, and pressing one lists its transactions under the chart; pressing a group also opens
// its largest subcategories, the rest as one Other. Display toggles the flows and keeps its choices in this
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
import { roundAmount, UNCATEGORIZED } from '../../engine/budget/model';
import { reportNotes } from '../../engine/words/reports';
import { recalledOr, remember } from '../data/choices';
import { useReads, useView } from '../data/context';
import { Button, Icon, Popover, Stack } from '../kit';
import {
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
import { type ReportEntrance, useOpeningEntrance } from './motion';
import { ReportNotes } from './ReportNotes';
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

/** The Display menu before anything is chosen: groups only, each opened by pressing it. */
const DISPLAY_DEFAULTS: IncomeBreakdownOptions = { ...INCOME_BREAKDOWN_DEFAULTS, showSubcategories: false };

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

type Graph = ReturnType<typeof incomeBreakdown>;

/** How many of an open group's categories are drawn before the rest become one Other. */
const OPEN_SHOWN = 7;
/** What selects a group's Other, in the address. */
const otherPick = (categoryKey: string | undefined) => `other:${categoryKey ?? ''}`;

/**
 * The graph with its groups closed, but for the one `selected` is or is in: that one shows its largest categories and
 * one Other for the rest, which `selected` opens too when it is that Other or a category in it.
 */
function foldBreakdown(graph: Graph, selected: string | undefined, digits: number): Graph {
  const open = graph.nodes.find(
    (n) => n.categoryKey !== undefined && (n.pick === selected || otherPick(n.categoryKey) === selected),
  )?.categoryKey;
  const subs = open === undefined ? [] : graph.nodes.filter((n) => n.kind === 'sub' && n.categoryKey === open);
  const rest = subs.length > OPEN_SHOWN + 1 ? subs.slice(OPEN_SHOWN) : [];
  const small = selected === otherPick(open) || rest.some((n) => n.pick === selected) ? [] : rest;
  const smallIds = new Set(small.map((n) => n.id));
  const shown = new Set(subs.filter((n) => !smallIds.has(n.id)).map((n) => n.id));
  const nodes = graph.nodes.filter((n) => n.kind !== 'sub' || shown.has(n.id));
  const links = graph.links.filter((l) => l.kind !== 'sub' || shown.has(l.target));
  const smallLinks = graph.links.filter((l) => smallIds.has(l.target));
  if (open !== undefined && smallLinks.length) {
    const id = `sub-other:${open}`;
    const value = small.reduce((s, n) => roundAmount(s + n.value, digits), 0);
    nodes.push({
      id,
      name: `Other (${small.length})`,
      kind: 'sub',
      column: 'sub',
      value,
      categoryKey: open,
      rows: small.flatMap((n) => n.rows ?? []),
      pick: otherPick(open),
    });
    links.push({
      ...smallLinks[0],
      id: `${smallLinks[0].source}->${id}`,
      target: id,
      value,
      share: smallLinks.reduce((s, l) => s + l.share, 0),
    });
  }
  return { ...graph, nodes, links };
}

/** The Display menu's choices, kept in this browser. */
function useDisplayChoices(): [IncomeBreakdownOptions, (patch: Partial<IncomeBreakdownOptions>) => void] {
  const [options, setOptions] = useState<IncomeBreakdownOptions>(() => ({
    showIncome: recalledOr(OPTION_KEYS.showIncome, INCOME_BREAKDOWN_DEFAULTS.showIncome),
    showExpense: recalledOr(OPTION_KEYS.showExpense, INCOME_BREAKDOWN_DEFAULTS.showExpense),
    showSubcategories: recalledOr(OPTION_KEYS.showSubcategories, DISPLAY_DEFAULTS.showSubcategories),
    showNet: recalledOr(OPTION_KEYS.showNet, INCOME_BREAKDOWN_DEFAULTS.showNet),
    groupPositive: recalledOr(OPTION_KEYS.groupPositive, INCOME_BREAKDOWN_DEFAULTS.groupPositive),
  }));
  const change = (patch: Partial<IncomeBreakdownOptions>) => {
    const next = { ...options, ...patch };
    setOptions(next);
    for (const k of Object.keys(patch) as (keyof IncomeBreakdownOptions)[]) remember(OPTION_KEYS[k], next[k]);
  };
  return [options, change];
}

type Layout = NonNullable<ReturnType<typeof layoutIncomeBreakdown>>;
type Focus = { type: 'node' | 'link'; id: string };
type Hover = Focus & { x: number; y: number };

/** What `focus` joins: a node with its flows and their other ends, a flow with both its ends. */
function connectedTo(focus: Focus | null, layout: Layout): { links: Set<string>; nodes: Set<string> } | null {
  if (!focus) return null;
  if (focus.type === 'node') {
    const links = layout.links.filter((l) => l.source === focus.id || l.target === focus.id);
    return {
      links: new Set(links.map((l) => l.id)),
      nodes: new Set([focus.id, ...links.flatMap((l) => [l.source, l.target])]),
    };
  }
  const link = layout.links.find((l) => l.id === focus.id);
  return link ? { links: new Set([link.id]), nodes: new Set([link.source, link.target]) } : null;
}

/** What the pointer is on: a node's name and sum, or a flow's two ends, its sum and its share. */
function Tip({ hover, layout }: { hover: Hover; layout: Layout }) {
  const { currency } = useView();
  const left = Math.max(100, Math.min(hover.x, Math.max(100, layout.width - 100)));
  const place = { 'data-below': hover.y < 84 || undefined, style: { left, top: hover.y } };
  if (hover.type === 'node') {
    const node = layout.nodes.find((n) => n.id === hover.id);
    if (!node) return null;
    return (
      <div className="dd-trends-tip dd-tip-over" {...place}>
        <span className="dd-trends-tip-title">{node.name}</span>
        <strong className="dd-trends-tip-figure">
          <Money amount={node.value} symbol />
        </strong>
      </div>
    );
  }
  const link = layout.links.find((l) => l.id === hover.id);
  const source = layout.nodes.find((n) => n.id === link?.source);
  const target = layout.nodes.find((n) => n.id === link?.target);
  if (!link || !source || !target) return null;
  return (
    <div className="dd-trends-tip dd-tip-over" {...place}>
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

/** The range's income, spending and net, over the chart. */
function Totals({ graph, entrance }: { graph: Graph; entrance: ReportEntrance }) {
  const stat = (label: string, value: number, colored = false) => (
    <div className="dd-ib-stat">
      <span className="dd-ib-stat-label">{label}</span>
      <span className="dd-ib-stat-value">
        <EntranceFigure
          value={value}
          entrance={entrance}
          format={(n) => <Money amount={n} symbol colored={colored || undefined} />}
        />
      </span>
    </div>
  );
  return (
    <div className="dd-ib-head">
      {stat('Income', graph.totalIncome)}
      {stat('Spending', graph.totalExpense)}
      {stat('Net', graph.net, true)}
    </div>
  );
}

function NoMonths({ go }: { go: IncomeBreakdownProps['go'] }) {
  return (
    <div className="dd-surface dd-empty dd-empty-small">
      <p>No months in this report.</p>
      <p className="why">
        Nothing is recorded between the months chosen for the accounts chosen. The filters only choose what is reported;
        no figure changes.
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
  );
}

/** The Sankey. The pointer on a node or a flow lights what it joins; pressing one with transactions behind it lists them. */
function Flows({
  graph,
  layout,
  chosen,
  slotFor,
  onSelect,
}: {
  graph: Graph;
  layout: Layout;
  chosen: BreakdownNode | undefined;
  slotFor: (key: string | undefined) => number | undefined;
  onSelect: (pick: string | null) => void;
}) {
  const { currency } = useView();
  const uid = sheenUid(useId());
  const svgRef = useRef<SVGSVGElement>(null);
  const [pointed, setHover] = useState<Hover | null>(null);
  // Opening or closing a group can take away what the pointer was on.
  const hover = pointed && [...layout.nodes, ...layout.links].some((x) => x.id === pointed.id) ? pointed : null;
  const point = (e: React.MouseEvent) => {
    const box = svgRef.current?.getBoundingClientRect();
    return { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) };
  };
  const enter = (e: React.MouseEvent, type: 'node' | 'link', id: string) => setHover({ type, id, ...point(e) });
  const move = (e: React.MouseEvent) => {
    const p = point(e);
    setHover((was) => (was ? { ...was, ...p } : was));
  };
  // What is lit: what the pointer is on, else what is pressed.
  const focus: Focus | null = hover ?? (chosen ? { type: 'node', id: chosen.id } : null);
  const connected = connectedTo(focus, layout);
  const pickOf = (id: string) => graph.nodes.find((n) => n.id === id)?.pick;
  const labelOf = (node: BreakdownNode, maxWidth: number) => trim(node.name, Math.max(4, Math.floor(maxWidth / 6.6)));
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: a drawing of buttons named together, not a form's fieldset */}
      <svg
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
                if (pick) onSelect(pick);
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
                'aria-pressed': node.pick === chosen?.pick,
                'aria-label': `${node.name} ${currency.format(node.value)}, show transactions`,
                'data-keeps-selection': '',
                onClick: () => onSelect(node.pick ?? null),
                onKeyDown: (e: KeyboardEvent) => {
                  if (e.key !== 'Enter' && e.key !== ' ') return;
                  e.preventDefault();
                  // Other gives way to the categories in it: the focus goes to their group, not lost with it.
                  if (node.pick === otherPick(node.categoryKey)) {
                    const group = layout.nodes.find((n) => n.kind === 'expense' && n.categoryKey === node.categoryKey);
                    svgRef.current?.querySelector<SVGGElement>(`[data-node="${group?.id}"]`)?.focus();
                  }
                  onSelect(node.pick ?? null);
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
              <text className="dd-ib-node-name" x={node.label.x} y={node.label.y1} textAnchor={node.label.anchor}>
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
      {hover && <Tip hover={hover} layout={layout} />}
    </>
  );
}

export function IncomeBreakdownReport({ state, report, choices, filter, filters, exporter, go }: IncomeBreakdownProps) {
  const reads = useReads();
  const view = useView();
  const { currency } = view;
  const rtl = useRtl();
  const [options, changeOptions] = useDisplayChoices();
  const entrance = useOpeningEntrance(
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
  const whole = useMemo(
    () => incomeBreakdown(report, { ...options, showSubcategories: true }, currency.digits),
    [report, options, currency.digits],
  );
  const graph = useMemo(
    () => (options.showSubcategories ? whole : foldBreakdown(whole, state.selected, currency.digits)),
    [whole, options.showSubcategories, state.selected, currency.digits],
  );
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

  // What is pressed: a payee, a category or a group, by the rows it stands for. Budget and Net have no transactions of
  // their own. The address may name one the graph no longer has (a filter, a Display choice): then nothing is.
  // An opened Other is drawn as the categories in it, so its group is what is pressed.
  const chosen =
    state.selected === undefined
      ? undefined
      : (graph.nodes.find((n) => n.pick === state.selected) ??
        graph.nodes.find((n) => n.kind === 'expense' && otherPick(n.categoryKey) === state.selected));
  const select = (pick: string | null) => go({ selected: toggleReportSelection(state.selected, pick) }, 'replace');
  useEscapeClears(state.selected, () => select(null));
  const listing = chosen !== undefined;
  const items = useMemo(() => (listing ? reads.reportItems('income-expense', filter) : []), [reads, filter, listing]);
  const lines = useMemo(() => {
    if (!chosen) return [];
    const accounts = new Map(choices.accounts.map((a) => [a.id, a.name]));
    const categories = new Map(choices.groups.flatMap((g) => g.categories.map((c) => [c.id, c.name] as const)));
    return linesOf(itemsBehind(chosen, items), {
      account: (id) => accounts.get(id) ?? id,
      category: (id) => (id && id !== UNCATEGORIZED ? (categories.get(id) ?? id) : 'Uncategorized'),
    });
  }, [chosen, items, choices]);
  // A group opens in the chart, which stays in sight for it.
  const panel = useBroughtIntoView(chosen?.kind === 'expense' ? undefined : chosen?.pick);

  const notes = reportNotes(report);
  const empty = report.months.length === 0;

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
        <NoMonths go={go} />
      ) : (
        <div className="dd-ib">
          <section className="dd-surface dd-ib-card" aria-label="Income breakdown chart">
            <Totals graph={graph} entrance={entrance} />
            <div className="dd-ib-chart" ref={chartEl}>
              {layout && layout.links.length > 0 ? (
                <Flows
                  key={entrance.run}
                  graph={graph}
                  layout={layout}
                  chosen={chosen}
                  slotFor={slotFor}
                  onSelect={select}
                />
              ) : (
                <div className="dd-empty dd-empty-small">
                  <p>No flows to show.</p>
                  <p className="why">
                    Nothing came in or went out in these months, or the flows chosen in Display are hidden. Widen the
                    months or filters, or turn a flow back on.
                  </p>
                </div>
              )}
            </div>
            <ReportNotes notes={notes} />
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
  const changed = keys.some((k) => options[k] !== DISPLAY_DEFAULTS[k]);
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
