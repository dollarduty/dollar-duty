// What the page shows while a budget is read: the budget page itself, its toolbar, month cards, column heads and the
// inspector's frame drawn as they are, with a grey bar only where the budget's own words or figures will be, from the
// first frame, as the sidebar's bars are (without this, the page stayed blank for its first 300 ms beside the sidebar's
// bars, and read as broken). It has the layout the page will have (the months and the inspector the reader last chose,
// Compact rows), so the budget arrives as data filling in, not a page rearranging. The budget's is drawn in the page's
// own markup and classes, its columns sized by the page's rules from what the page measured last, so every line,
// control and title-bar button is where the page's will be to the pixel. It fades in over that time
// (reading.css), so a read from this computer's copy never flashes a hard placeholder, and once up it stays a
// moment (useReadingHold). No figure is drawn that is not the budget's. Past 5 s it says it is still reading and
// offers a way out. Reduce Motion stills the shimmer (reading.css).
import { type CSSProperties, Fragment, useEffect, useRef, useState } from 'react';
import { FILTERS, type FilterId, type ViewChoice } from '../../engine/budget/plan';
import type { Problem } from '../../engine/budget/session';
import { problemWords } from '../../engine/words/problem';
import { Centered } from './Centered';
import { recalled, remember } from '../data/choices';
import { useBudgetFilter, useProgressBars } from '../data/progress-bars';
import {
  columnWidths,
  figureWidth,
  FIGURE_MIN,
  monthAfter,
  monthCount,
  monthTense,
  namesWidth,
  PAGE_PADDING,
  shownMonths,
  tableMinWidth,
} from '../model/budget-grid';
import { monthName, shortMonthName } from '../model/months';
import { arrivedMonth } from '../model/place';
import { SIDE_PANEL_WIDTH_KEY, storedPanelWidth } from '../model/side-panel-width';
import { useElementWidth } from '../ui/element-width';
import { InTitlebar } from '../ui/InTitlebar';
import { onToggleInspector, publishInspectorShown, publishMonths } from '../ui/commands';
import {
  BUDGET_SIZES_KEY,
  BUDGETED_WORD_KEY,
  parseBudgetSizes,
  rememberedBudgetedWord,
  type SkeletonRow,
  skeletonRows,
} from '../model/reading-skeleton';
import { Button, Icon, IconButton, Paragraph, Stack } from '../kit';
import { BudgetFilter } from '../budget/BudgetFilter';
import { caretBox, groupHeadBox, nameBox, pickedBox } from '../budget/table-look';
import { ROW_MODES } from '../budget/BudgetCorner';
import { MonthStrip, type RowMode } from '../budget/MonthPicker';

/** A screen reader hears "Reading the budget…" only past this, so a quick read says nothing. */
const WAIT_MS = 300;
/** When the slow note appears. */
const SLOW_MS = 5000;
/** What the budget page keeps (BudgetPage.tsx): how many months, the inspector, Compact rows. */
const MONTHS_KEY = 'dd.desktop.budgetMonths';
const INSPECTOR_KEY = 'dd.desktop.inspector';
const COMPACT_KEY = 'dd.desktop.budgetCompact';
/** Rows drawn: more than a tall window shows; the foot fades out. */
const ROW_COUNT = 30;

/** `idle`: nothing is being read (no budget is open yet), so it never says one is. */
export function Reading({
  idle = false,
  onSwitch,
  page = 'budget',
  problem = null,
}: {
  idle?: boolean;
  onSwitch: () => void;
  page?: string;
  problem?: Problem | null;
}) {
  const [shown, setShown] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (idle) return;
    const show = setTimeout(() => setShown(true), WAIT_MS);
    const late = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(late);
    };
  }, [idle]);
  // A browser without Web Locks cannot sync at all: say why instead of leaving the reading skeleton up forever.
  if (problem?.kind === 'unsupported-browser') {
    return (
      <Centered>
        <Paragraph role="alert" style={{ margin: 0 }}>
          {problemWords(problem)}
        </Paragraph>
      </Centered>
    );
  }
  return (
    <div className="dd-reading" aria-busy="true">
      {page === 'budget' ? (
        <Skeleton />
      ) : page === 'reports' ? (
        <ReportsSkeleton />
      ) : (
        <TableSkeleton kind={page === 'payees' || page === 'schedules' ? page : 'accounts'} />
      )}
      {slow && (
        <div className="dd-reading-slow">
          <p>
            <strong>Still reading the budget.</strong> A big budget or a slow connection takes longer; nothing has been
            changed.
          </p>
          <span className="dd-reading-actions">
            {/* A fresh read: nothing can be changed before the budget is read, so starting over loses nothing. */}
            <Button onPress={() => window.location.reload()}>Try again</Button>
            <Button onPress={onSwitch}>Open another budget…</Button>
          </span>
        </div>
      )}
      {/* What a screen reader hears: once when reading starts, once if it is slow. */}
      <p className="dd-sr" role="status">
        {slow ? 'Still reading the budget.' : shown ? 'Reading the budget…' : ''}
      </p>
    </div>
  );
}

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** A bar: where one of the budget's words or figures will be. */
const Bar = ({ w, h }: { w: number | string; h?: number }) => (
  <span className="dd-skel" style={{ width: typeof w === 'number' ? `${w}%` : w, height: h }} />
);

/** The budget page as BudgetPage draws it: the same table, corner, month cards, column heads, rows and inspector, in the
 *  page's own classes, so every line and control is where the page's will be. Only the budget's words and figures are bars.
 *  Its columns are sized by the page's own rules from what the page measured last (BUDGET_SIZES_KEY). Inert: nothing in
 *  it can be pressed or focused, and a screen reader hears only the status line. */
function Skeleton() {
  const [kept] = useBudgetFilter();
  const [barsOn] = useProgressBars();
  const [most, setMost] = useState(() => monthCount(remembered(MONTHS_KEY)));
  const [inspector, setInspector] = useState(() => recalled(INSPECTOR_KEY));
  const compact = recalled(COMPACT_KEY);
  const bars = barsOn && !compact;
  const mode: RowMode = compact ? 'compact' : barsOn ? 'bars' : 'plain';
  const budgeted = rememberedBudgetedWord(remembered(BUDGETED_WORD_KEY));
  const sizes = parseBudgetSizes(remembered(BUDGET_SIZES_KEY));
  const dates = sizes?.dates ?? navigator.language ?? 'en-US';
  // The months the page will show: the one the phone was on, or this month, and the reader's count after it.
  const thisMonth = localMonth();
  const first = arrivedMonth() ?? thisMonth;
  const count = shownMonths(most);
  const months = Array.from({ length: count }, (_, i) => monthAfter(first, i));
  const inspected = months.includes(thisMonth) ? thisMonth : first;
  // The page's own sizing (BudgetPage): the names from the corner's measured lines, the figures from the window, as the page's are.
  const page = useRef<HTMLDivElement>(null);
  const width = useElementWidth(page);
  const [liveChips, setLiveChips] = useState(0);
  const names = namesWidth(sizes?.chips ?? liveChips, sizes?.actions ?? 0, width);
  const figure = figureWidth(width, count, names);
  const pageLeast = tableMinWidth(1, FIGURE_MIN, names) + PAGE_PADDING;
  const panelWidth = storedPanelWidth(remembered(SIDE_PANEL_WIDTH_KEY));
  const rows = skeletonRows(ROW_COUNT, count);
  const groups = rows.reduce<SkeletonRow[][]>((all, r) => {
    if (r.group || !all.length) all.push([]);
    all.at(-1)?.push(r);
    return all;
  }, []);
  // The title bar's months and inspector buttons are there from the first frame, as the page's are, and work: a choice
  // made while the budget is read is the page's when it arrives.
  useEffect(() => {
    publishMonths({
      most,
      shown: count,
      choose: (n) => {
        setMost(n);
        rememberText(MONTHS_KEY, String(n));
      },
    });
    publishInspectorShown(inspector);
  });
  useEffect(
    () =>
      onToggleInspector(() =>
        setInspector((on) => {
          remember(INSPECTOR_KEY, !on);
          return !on;
        }),
      ),
    [],
  );
  useEffect(
    () => () => {
      publishMonths(null);
      publishInspectorShown(null);
    },
    [],
  );
  const noop = () => {};
  return (
    <div
      className="dd-budget-wrap dd-skel-fade"
      aria-hidden="true"
      inert
      style={{ '--dd-page-least': `${pageLeast}px` } as CSSProperties}
    >
      <div className="dd-budget-pane">
        <div
          ref={page}
          className="dd-budget-page dd-skel-budget"
          data-scrollbar-in-padding=""
          style={{ '--dd-row': compact ? '30px' : '41px' } as CSSProperties}
        >
          <table
            className="dd-register dd-budget"
            data-months={count}
            style={{ minWidth: tableMinWidth(count, figure, names) }}
          >
            <colgroup>
              <col />
            </colgroup>
            {months.map((m) => (
              <colgroup key={m}>
                {columnWidths(figure).map((w, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a month's columns are fixed by position
                  <col key={i} style={{ width: w }} />
                ))}
              </colgroup>
            ))}
            <thead className="dd-head">
              <tr className="dd-head-cards">
                <td className="dd-corner">
                  <div className="dd-corner-box">
                    <div className="dd-corner-line">
                      <BudgetFilter
                        filter={isBuiltIn(kept) ? kept : 'all'}
                        onFilter={noop}
                        targets={sizes?.more ?? false}
                        onNewView={noop}
                        onEditView={noop}
                        onManageViews={noop}
                        onLeading={setLiveChips}
                      />
                    </div>
                    <div className="dd-corner-actions-line">
                      <Button variant="bare" className="dd-corner-add">
                        <Icon name="add" size={16} />
                        <span className="dd-add-text">Add group</span>
                      </Button>
                      <span className="dd-corner-undo">
                        <Button variant="bare" className="dd-tool" isDisabled>
                          <Icon name="undo" size={16} />
                        </Button>
                        <Button variant="bare" className="dd-tool" isDisabled>
                          <Icon name="redo" size={16} />
                        </Button>
                        <Button variant="bare" className="dd-tool">
                          <Icon name="history" size={16} />
                        </Button>
                      </span>
                      <Button variant="bare" className="dd-tool dd-corner-find">
                        <Icon name="search" size={16} />
                      </Button>
                    </div>
                  </div>
                </td>
                {months.map((m) => (
                  <td
                    key={m}
                    colSpan={3}
                    className="dd-month-head"
                    data-month={m}
                    data-tense={count > 1 ? monthTense(m, thisMonth) : undefined}
                  >
                    <section
                      className="dd-month-card"
                      data-month={m}
                      data-inspected={(count > 1 && m === inspected) || undefined}
                    >
                      <div className="dd-month-card-top">
                        {/* The month is the calendar's, not the budget's: drawn as its words. */}
                        <div className="dd-month-date">
                          <strong>{shortMonthName(m, dates).toLocaleUpperCase(dates)}</strong>
                          <span>{m.slice(0, 4)}</span>
                        </div>
                        <div className="dd-month-hero">
                          <span className="dd-skel dd-skel-atb" />
                        </div>
                        <div className="dd-month-tools">
                          <Button variant="bare" style={{ padding: 4 }}>
                            <Icon name="bolt" size={14} />
                          </Button>
                          <Button variant="bare" className="dd-month-note" data-empty="">
                            <Icon name="note" size={14} />
                          </Button>
                        </div>
                      </div>
                    </section>
                  </td>
                ))}
              </tr>
              <tr className="dd-head-names">
                <th scope="col" className="dd-corner-actions">
                  <div className="dd-names-head">
                    <button type="button" className="dd-fold-all">
                      <Icon name="caret" size={10} />
                    </button>
                    <span className="dd-pick-slot">
                      <Pick />
                    </span>
                    <span className="dd-col-label">Category</span>
                    <div className="dd-rows-control dd-rows-tray">
                      {ROW_MODES.map(([m, icon]) => (
                        <button key={m} type="button" aria-pressed={mode === m}>
                          <Icon name={icon} size={12} />
                        </button>
                      ))}
                    </div>
                  </div>
                </th>
                {months.map((m) => (
                  <Fragment key={m}>
                    {/* The word the page used last (CategoryTable keeps it); a bar the first time, before it is known. */}
                    <th scope="col" className="num dd-col-head m-start">
                      <span className="dd-col-label">{budgeted ?? <Bar w="52px" h={8} />}</span>
                    </th>
                    <th scope="col" className="num dd-col-head">
                      <span className="dd-col-label">Activity</span>
                    </th>
                    <th scope="col" className="num dd-col-head m-end">
                      <span className="dd-col-label">Available</span>
                    </th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            {groups.map((g, gi) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
              <tbody key={gi}>
                {g.map((r, i) =>
                  r.group ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                    <tr key={i} className="dd-group">
                      <th scope="row" className="dd-name">
                        <div className={groupHeadBox}>
                          <span className={caretBox}>
                            <Icon name="caret" size={10} style={{ flexShrink: 0 }} />
                          </span>
                          <span className="dd-pick-slot">
                            <Pick />
                          </span>
                          <Bar w={`${r.name}%`} h={10} />
                        </div>
                      </th>
                      {months.map((m, mi) => (
                        <Fragment key={m}>
                          <td className="num m-start">
                            <Figure w={r.figures[mi]?.[0]} tall />
                          </td>
                          <td className="num">
                            <Figure w={r.figures[mi]?.[1]} tall />
                          </td>
                          <td className="num m-end">
                            <Figure w={52} tall />
                          </td>
                        </Fragment>
                      ))}
                    </tr>
                  ) : (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                    <tr key={i} className="dd-cat">
                      <th scope="row" className="dd-name">
                        <div className={`${nameBox} ${pickedBox}`}>
                          <span className="dd-pick-slot">
                            <Pick />
                          </span>
                          {bars ? (
                            <div className="dd-skel-barname">
                              <Bar w={`${r.name}%`} />
                              <span className="dd-skel dd-skel-track" />
                            </div>
                          ) : (
                            <Bar w={`${r.name}%`} />
                          )}
                        </div>
                      </th>
                      {months.map((m, mi) => (
                        <Fragment key={m}>
                          <td className="num m-start">
                            <Figure w={r.figures[mi]?.[0]} />
                          </td>
                          <td className="num">
                            <Figure w={r.figures[mi]?.[1]} />
                          </td>
                          <td className="num m-end">
                            <span className="dd-skel-fig">
                              <span className="dd-skel dd-skel-pill" />
                            </span>
                          </td>
                        </Fragment>
                      ))}
                    </tr>
                  ),
                )}
              </tbody>
            ))}
          </table>
        </div>
        <div className="dd-scroll-plug" />
      </div>
      {inspector && (
        <aside className="dd-panel dd-inspector" style={panelWidth === null ? undefined : { width: panelWidth }}>
          <div className="dd-panel-head">
            <Stack style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <h2>{monthName(inspected, dates)}</h2>
              <span>Select a category to see or set its target.</span>
            </Stack>
            <IconButton icon="close" label="Close inspector" size={14} />
          </div>
          <div className="dd-panel-body" data-scrollbar-in-padding="">
            <Stack style={{ gap: 12, padding: '10px 14px' }}>
              <SummarySkeleton budgeted={budgeted} />
              {[2, 5].map((n, c) => (
                <section key={n} className="dd-insp-card">
                  <Bar w={c ? '96px' : '128px'} h={10} />
                  {Array.from({ length: n }, (_, k) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                    <div key={k} className="dd-insp-line">
                      <Bar w={`${44 + ((k * 11 + c * 7) % 4) * 9}%`} />
                      <Bar w="56px" />
                    </div>
                  ))}
                </section>
              ))}
            </Stack>
          </div>
        </aside>
      )}
      {/* The month strip in the title bar, as the page draws it there, on the same months. */}
      <InTitlebar>
        <div className="dd-skel-strip" inert>
          <MonthStrip
            first={first}
            count={count}
            selected={count > 1 ? inspected : undefined}
            current={thisMonth}
            dates={dates}
            from={first}
            to={months.at(-1) ?? first}
            landsAt={(m) => m}
            onSelect={noop}
          />
        </div>
      </InTitlebar>
    </div>
  );
}

/** The month's summary card: its heading and lines are always these words; only the figures are the budget's. */
function SummarySkeleton({ budgeted }: { budgeted: string | null | undefined }) {
  return (
    <section className="dd-insp-card">
      <h3>
        <Icon name="budget" size={12} />
        <span>Summary</span>
        <Icon name="caret" size={8} />
      </h3>
      {['Left over from last month', `${budgeted ?? 'Budgeted'} this month`, 'Activity', 'Available'].map((label, k) => (
        <div key={label} className="dd-insp-line" data-strong={k === 3 || undefined}>
          <span>{k === 1 && !budgeted ? <Bar w="130px" /> : label}</span>
          <Bar w={k === 3 ? '72px' : '60px'} />
        </div>
      ))}
    </section>
  );
}

/** This month, by this computer's calendar, as the page's "today" is. */
function localMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** The filter chip the reader chose last, if it is one every budget offers (a custom view is the budget's own). */
function isBuiltIn(choice: ViewChoice): choice is FilterId {
  return FILTERS.some((f) => f.id === choice);
}

function rememberText(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: the choice lasts the visit.
  }
}

/** A row's checkbox, as the page draws it (CategoryTable PickBox). */
const Pick = () => (
  <label className="dd-pick-hit">
    <input type="checkbox" className="dd-pick" tabIndex={-1} readOnly />
  </label>
);

/** A figure's bar at the end of its cell, where the page's figure sits (CategoryTable cellText). */
const Figure = ({ w = 40, tall = false }: { w?: number; tall?: boolean }) => (
  <span className="dd-skel-fig" data-group={tall || undefined}>
    <Bar w={`${w}%`} />
  </span>
);

/** What a cell holds when it is not a bar: a tick box, a round mark, a flag's room, a "…" menu, a cleared ring. */
type Mark = 'box' | 'dot' | 'none' | 'dots' | 'ring';
/** A list's or register's columns, as the page draws them: the heads' words (they never change), each column's share of the width, which end its figures sit at, and its marks. */
const TABLES: Record<
  'payees' | 'schedules' | 'accounts',
  { heads: string[]; flex: number[]; end: number[]; tall: number; marks: Record<number, Mark> }
> = {
  payees: {
    heads: ['Name', 'Category', 'Rules', ''],
    flex: [671, 346, 170, 50],
    end: [],
    tall: 38,
    marks: { 3: 'dots' },
  },
  schedules: {
    heads: ['Payee', 'Account', 'Category', 'Next date', 'Repeats', 'Amount', ''],
    flex: [275, 200, 366, 110, 140, 110, 50],
    end: [5],
    tall: 38,
    marks: { 6: 'dots' },
  },
  accounts: {
    heads: ['', '', '', 'Date', 'Payee', 'Category', 'Memo', 'Outflow', 'Inflow', ''],
    flex: [48, 28, 40, 116, 198, 322, 228, 101, 101, 56],
    end: [7, 8],
    tall: 42,
    marks: { 0: 'box', 1: 'dot', 2: 'none', 9: 'ring' },
  },
};

/** A cell's mark. */
function MarkCell({ mark }: { mark: Mark }) {
  if (mark === 'none') return null;
  return <span className={`dd-skel dd-skel-${mark}`} />;
}

/** An account's head: its name and status over the three balances, each with its own word. */
function AccountHead() {
  return (
    <>
      <div className="dd-skel-acchead">
        <Bar w="190px" h={22} />
        <Bar w="150px" h={10} />
        <span className="dd-skel-balances">
          {['Cleared', '+', 'Uncleared', '=', 'Working Balance'].map((w) =>
            w === '+' || w === '=' ? (
              <span key={w} className="dd-skel-op">
                {w}
              </span>
            ) : (
              <span key={w} className="dd-skel-balance">
                <Bar w="92px" h={18} />
                <span className="dd-skel-word">{w}</span>
              </span>
            ),
          )}
        </span>
      </div>
      <div className="dd-skel-bar dd-skel-accbar">
        <span className="dd-skel-btn dd-skel-primary">+ Add Transaction</span>
        <span className="dd-skel-word">Filter</span>
        <span className="dd-skel dd-skel-chip" style={{ width: 130, height: 26 }} />
        <span className="dd-skel dd-skel-chip" style={{ width: 96, height: 26 }} />
        <span className="dd-skel-word dd-skel-end">Reconcile</span>
        <span className="dd-skel dd-skel-tool" style={{ width: 240, height: 28 }} />
      </div>
    </>
  );
}

/** A register or list (Accounts, Payees, Schedules): its toolbar, the columns' heads in their own words, and the rows. */
function TableSkeleton({ kind }: { kind: keyof typeof TABLES }) {
  const t = TABLES[kind];
  const rows = skeletonRows(24, 1);
  return (
    <div
      className="dd-skel-page dd-skel-table"
      data-kind={kind}
      aria-hidden="true"
      style={{ '--dd-row': `${t.tall - 1}px` } as React.CSSProperties}
    >
      <div className="dd-skel-pane">
        {kind === 'accounts' ? (
          <AccountHead />
        ) : (
          <div className="dd-skel-bar dd-skel-listbar">
            {kind === 'payees' ? (
              <>
                <span className="dd-skel dd-skel-box" />
                <span className="dd-skel-word">Show hidden payees</span>
              </>
            ) : (
              <span className="dd-skel dd-skel-chip" style={{ width: 132, height: 28, borderRadius: 7 }} />
            )}
            <span className="dd-skel dd-skel-tool dd-skel-end" style={{ width: 240, height: 28 }} />
          </div>
        )}
        <div className="dd-skel-heads dd-skel-tablehead">
          {t.flex.map((w, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing; two columns can share a width
              key={`${t.heads[i]}${i}`}
              className="dd-skel-cell"
              data-end={t.end.includes(i) || undefined}
              style={{ flex: `${w} 1 ${w}px` }}
            >
              <span className="dd-skel-label">{t.heads[i]}</span>
            </span>
          ))}
        </div>
        <div className="dd-skel-rows-area">
          {rows.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
            <div key={i} className="dd-skel-row dd-skel-tablerow">
              {t.flex.map((w, c) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing; two columns can share a width
                  key={`${t.heads[c]}${c}`}
                  className="dd-skel-cell"
                  data-end={t.end.includes(c) || undefined}
                  style={{ flex: `${w} 1 ${w}px` }}
                >
                  {t.marks[c] ? (
                    <MarkCell mark={t.marks[c]} />
                  ) : (
                    <Bar w={`${t.end.includes(c) ? 40 + ((i + c) % 3) * 12 : 38 + ((r.name + c * 9) % 5) * 11}%`} />
                  )}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Reports: the tabs in their own words, the filter chips, the chart's bars, and the side panel's cards. */
const REPORT_TABS = [
  'Spending Breakdown',
  'Spending Trends',
  'Outflow Over Time',
  'Income v. Expense',
  'Income Breakdown',
  'Net Worth',
  'Balance Over Time',
  'Age of Money',
];
function ReportsSkeleton() {
  return (
    <div className="dd-skel-page" aria-hidden="true">
      <div className="dd-skel-pane dd-skel-report">
        <div className="dd-skel-tabs">
          {REPORT_TABS.map((t, i) => (
            <span key={t} className="dd-skel-tab" data-first={i === 0 || undefined}>
              {t}
            </span>
          ))}
        </div>
        <div className="dd-skel-chips dd-skel-filters">
          {[28, 112, 96, 84, 64, 56].map((w) => (
            <span key={w} className="dd-skel dd-skel-chip" style={{ width: w }} />
          ))}
        </div>
        <div className="dd-skel-chart">
          {[92, 74, 61, 49, 38, 30, 22, 16].map((w) => (
            <span key={w} className="dd-skel-barrow">
              <Bar w="96px" h={9} />
              <span className="dd-skel dd-skel-hbar" style={{ width: `${w}%` }} />
            </span>
          ))}
        </div>
      </div>
      <div className="dd-skel-panel">
        <div className="dd-skel-panel-head">
          <Bar w="46%" h={16} />
          <Bar w="30%" h={9} />
        </div>
        <div className="dd-skel-insp">
          <Bar w="38%" h={22} />
          <Bar w="62%" h={9} />
        </div>
        <div className="dd-skel-insp">
          <Bar w="52%" h={10} />
          {[0, 1, 2].map((k) => (
            <span key={k} className="dd-skel-line">
              <Bar w={`${40 + k * 12}%`} />
              <Bar w="44px" />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
