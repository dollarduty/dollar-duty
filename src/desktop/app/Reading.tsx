// What the page shows while a budget is read: the budget page itself, its toolbar, month cards, column heads and the
// inspector's frame drawn as they are, with a grey bar only where the budget's own words or figures will be, from the
// first frame, as the sidebar's bars are (without this, the page stayed blank for its first 300 ms beside the sidebar's
// bars, and read as broken). It has the layout the page will have (the months and the inspector the reader last chose,
// Compact rows), so the budget arrives as data filling in, not a page rearranging. The budget's is drawn in the page's
// own markup and classes, its columns sized by the page's rules from what the page measured last, so every line,
// control and title-bar button is where the page's will be to the pixel. It fades in over that time
// (reading.css), so a read from this computer's copy never flashes a hard placeholder, and once up it stays a
// moment (useReadingHold). No figure is drawn that is not the budget's. Past 5 s it says it is still reading and
// offers a way out. Reduce Motion stills the shimmer (reading.css). A register, Payees, Schedules and Reports are drawn
// the same way, in their pages' own classes; a change to one of those pages' heads or tabs is made here too.
import { type CSSProperties, Fragment, type ReactNode, useEffect, useRef, useState } from 'react';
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
import { amountColumnWidth } from '../model/register';
import type { ReportState } from '../model/routes';
import { useNarrowWindow } from '../ui/narrow';
import { table } from '../ui/page-table';
import { useRoute } from '../ui/router';
import { SearchBox } from '../ui/SearchBox';
import { ClearedMark } from '../accounts/ClearedMark';
import { drawn, useRegisterColumns } from '../accounts/columns';
import { RegisterHead } from '../accounts/RegisterHead';
import { useRegisterSort } from '../accounts/saved-sort';
import { useTableSort } from '../ui/table-sort';
import { Button, Icon, IconButton, Paragraph, SortHead, Stack } from '../kit';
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
/** Rows drawn: more than a tall window shows. */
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
      ) : page === 'payees' || page === 'schedules' ? (
        <ListSkeleton kind={page} />
      ) : (
        <RegisterSkeleton />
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
                    data-tense={monthTense(m, thisMonth)}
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
      {['Left over from last month', `${budgeted ?? 'Budgeted'} this month`, 'Activity', 'Available'].map(
        (label, k) => (
          <div key={label} className="dd-insp-line" data-strong={k === 3 || undefined}>
            <span>{k === 1 && !budgeted ? <Bar w="130px" /> : label}</span>
            <Bar w={k === 3 ? '72px' : '60px'} />
          </div>
        ),
      )}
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

const nothing = () => {};

/** A word's bar in a row, of unequal widths as words are. */
const cellBar = (i: number, c: number) => <Bar w={`${36 + ((i * 7 + c * 9) % 5) * 9}%`} />;

/** An account's register as AccountPage draws it: its header, toolbar and column heads, in the page's own classes. */
function RegisterSkeleton() {
  const route = useRoute();
  const accountId = route.page === 'accounts' ? route.accountId : 'all';
  const all = accountId === 'all';
  const narrow = useNarrowWindow();
  const [settings] = useRegisterColumns(accountId);
  const [sort] = useRegisterSort(accountId);
  const columns = drawn(settings, all, narrow);
  const extra = ((columns.check ? 130 : 0) + (columns.balance ? 150 : 0)) * 1.5;
  const words = [all, true, columns.check, true, true, columns.memo].filter(Boolean).length;
  return (
    <div className="dd-skel-page" aria-hidden="true" inert>
      <div className="dd-reg-head">
        <h1>{all ? 'All accounts' : <Bar w="170px" h={18} />}</h1>
        <div className="dd-balances">
          <Balance caption="Cleared" mark={<ClearedMark cleared />} />
          <span className="op">+</span>
          <Balance caption="Uncleared" mark={<ClearedMark cleared={false} />} />
          <span className="op">=</span>
          <Balance caption="Working Balance" />
        </div>
      </div>
      <div className="dd-reg-card">
        <div className="dd-reg-tools">
          <Button variant="primary" style={{ marginRight: 6 }}>
            <Icon name="add" size={10} style={{ marginRight: 4 }} /> Add Transaction
          </Button>
          <Button variant="bare" className="dd-tool">
            <Icon name="filter" size={16} /> Filter
          </Button>
          <Stack style={{ flex: 1 }} />
          {!all && (
            <Button variant="bare" className="dd-tool">
              <Icon name="lock" size={16} /> Reconcile
            </Button>
          )}
          <Button variant="bare" className="dd-tool">
            <Icon name="arrow-down" size={16} /> Import <Icon name="caret" size={8} />
          </Button>
          <Button variant="bare" className="dd-tool" style={{ marginInlineEnd: all ? 6 : undefined }}>
            <Icon name="eye" size={16} /> View <Icon name="caret" size={8} />
          </Button>
          {!all && (
            <Button variant="bare" className="dd-tool" style={{ marginInlineEnd: 6 }}>
              <Icon name="more" size={16} />
            </Button>
          )}
          <SearchBox register={accountId} query="" onQuery={nothing} suggest={false} />
        </div>
        <div className="dd-skel-scroll">
          <table className={`${table} dd-register`} style={{ '--dd-reg-extra': `${extra}px` } as CSSProperties}>
            <RegisterHead
              all={all}
              columns={columns}
              sort={sort}
              onSort={nothing}
              selection={{ chosen: [], all: nothing, clear: nothing }}
              count={0}
              amountWidth={amountColumnWidth(['$100,000.00'])}
            />
            <tbody>
              {Array.from({ length: ROW_COUNT }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                <tr key={i}>
                  <td>
                    <input type="checkbox" readOnly />
                  </td>
                  <td className="dd-info-col" />
                  {columns.flag && (
                    <td className="dd-flag-col">
                      <Icon name="flag-outline" size={16} className="dd-pennant dd-skel-flag" />
                    </td>
                  )}
                  {Array.from({ length: words }, (_, c) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
                    <td key={c}>{cellBar(i, c)}</td>
                  ))}
                  <td className="num">{i % 4 !== 0 && <Bar w="62%" />}</td>
                  <td className="num">{i % 4 === 0 && <Bar w="62%" />}</td>
                  {columns.balance && (
                    <td className="num">
                      <Bar w="60%" />
                    </td>
                  )}
                  {columns.cleared && (
                    <td style={{ textAlign: 'center' }}>
                      <span className="dd-skel dd-skel-ring" />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/** One of the header's balances: its figure's bar over its own word. */
const Balance = ({ caption, mark }: { caption: string; mark?: ReactNode }) => (
  <span className="fig">
    <span className="cap">
      {mark && <span style={{ display: 'inline-flex' }}>{mark}</span>}
      <span>{caption}</span>
    </span>
    <strong>
      <Bar w="104px" h={14} />
    </strong>
  </span>
);

/** The lists' columns, as their pages head them (PayeesPage, SchedulesPage). */
const LISTS: Record<
  'payees' | 'schedules',
  { find: string; natural: string; heads: { id: string; word: string; width?: string | number; num?: boolean }[] }
> = {
  payees: {
    find: 'Filter payees…',
    natural: 'name',
    heads: [
      { id: 'name', word: 'Name' },
      { id: 'category', word: 'Category', width: '28%' },
      { id: 'rules', word: 'Rules', width: 170 },
    ],
  },
  schedules: {
    find: 'Filter schedules…',
    natural: 'date',
    heads: [
      { id: 'payee', word: 'Payee', width: '22%' },
      { id: 'account', word: 'Account', width: '16%' },
      { id: 'category', word: 'Category' },
      { id: 'date', word: 'Next date', width: '6.875rem' },
      { id: 'repeats', word: 'Repeats', width: '8.75rem' },
      { id: 'amount', word: 'Amount', width: '6.875rem', num: true },
    ],
  },
};

/** Payees or Schedules as its page draws it: the tools, the column heads, and each row's menu. */
function ListSkeleton({ kind }: { kind: keyof typeof LISTS }) {
  const { find, natural, heads } = LISTS[kind];
  const [sort] = useTableSort(kind);
  return (
    <div className="dd-skel-page" aria-hidden="true" inert>
      <Stack className="dd-page-tools" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {kind === 'payees' ? (
          <label
            style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--d-text-2)', whiteSpace: 'nowrap' }}
          >
            <input type="checkbox" readOnly /> Show hidden payees
          </label>
        ) : (
          <Button variant="primary">
            <Icon name="add" size={10} style={{ marginRight: 4 }} /> Add new schedule
          </Button>
        )}
        <Stack style={{ flex: 1 }} />
        <SearchBox register="all" query="" onQuery={nothing} placeholder={find} suggest={false} />
      </Stack>
      <div className="dd-page-table dd-skel-scroll">
        <table className={`${table} dd-${kind}-table`}>
          <thead>
            <tr>
              {heads.map((h) => (
                <SortHead
                  key={h.id}
                  id={h.id}
                  sort={sort}
                  natural={{ key: natural, dir: 'asc' }}
                  onSort={nothing}
                  className={h.num ? 'num' : undefined}
                  style={{ width: h.width }}
                >
                  {h.word}
                </SortHead>
              ))}
              <th style={{ width: 'calc(40px + var(--dd-edge, 0px))' }} />
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ROW_COUNT }, (_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed drawing
              <tr key={i}>
                {heads.map((h, c) => (
                  <td key={h.id} className={h.num ? 'num' : undefined}>
                    {cellBar(i, c)}
                  </td>
                ))}
                <td style={{ textAlign: 'center', padding: 0 }}>
                  <Button variant="bare" style={{ padding: 6 }}>
                    <Icon name="more" size={14} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Reports' tabs, in their own words (ReportsPage TABS, which loads with the charts). */
const REPORT_TABS: [NonNullable<ReportState['tab']>, string][] = [
  ['spending', 'Spending Breakdown'],
  ['trends', 'Spending Trends'],
  ['outflow-over-time', 'Outflow Over Time'],
  ['income-expense', 'Income v. Expense'],
  ['income-breakdown', 'Income Breakdown'],
  ['net-worth', 'Net Worth'],
  ['balance-over-time', 'Balance Over Time'],
  ['age-of-money', 'Age of Money'],
];

/** Reports as its page draws it: the tabs, the report's bar, and the open report's cards. */
function ReportsSkeleton() {
  const route = useRoute();
  const state: ReportState = route.page === 'reports' ? route : {};
  const tab = state.tab ?? 'spending';
  return (
    <div className="dd-skel-page" aria-hidden="true" inert>
      <div className="dd-reports-head">
        <div className="dd-tabs">
          {REPORT_TABS.map(([id, word]) => (
            <button key={id} type="button" className="dd-tab" aria-pressed={id === tab}>
              {word}
            </button>
          ))}
        </div>
      </div>
      <div className="dd-spend-wrap">
        <div className="dd-spend-page dd-skel-scroll">
          {tab !== 'age-of-money' && <ReportBarSkeleton state={state} tab={tab} />}
          {tab === 'spending' ? <SpendingSkeleton by={state.by ?? 'category'} /> : <ChartSkeleton />}
        </div>
      </div>
    </div>
  );
}

/** The report's bar: the months, the filters and Export. A filter that is on is the budget's own words: a bar. */
function ReportBarSkeleton({ state, tab }: { state: ReportState; tab: string }) {
  const accountsOnly = tab === 'net-worth' || tab === 'balance-over-time';
  const menu = (word: string | null) => (
    <Button key={word} variant="normal" className="dd-filter-menu">
      <span className="dd-filter-label">{word ?? <Bar w="84px" />}</span>
      <Icon name="caret" size={8} />
    </Button>
  );
  const listed = (list: 'accounts' | 'categories' | 'payees', word: string) =>
    menu(state[list] || state.without?.[list] ? null : word);
  return (
    <div className="dd-spend-bar">
      <div className="dd-period">
        <Button variant="normal" className="dd-bar-button dd-period-step">
          <Icon name="chevron-left" size={14} className="dd-mirror" />
        </Button>
        {menu(tab === 'spending' && !state.months ? 'This Month' : null)}
        <Button variant="normal" className="dd-bar-button dd-period-step" isDisabled>
          <Icon name="chevron-right" size={14} className="dd-mirror" />
        </Button>
      </div>
      <span className="dd-spend-bar-rule" />
      {listed('accounts', accountsOnly ? 'All accounts' : 'Budget accounts')}
      {!accountsOnly && listed('categories', 'All categories')}
      {!accountsOnly && listed('payees', 'All payees')}
      <span style={{ flex: 1 }} />
      {tab !== 'outflow-over-time' && (
        <Button variant="normal" className="dd-bar-button">
          Export
        </Button>
      )}
    </div>
  );
}

const LENSES = [
  ['category', 'Categories'],
  ['group', 'Groups'],
  ['payee', 'Payees'],
] as const;

/** Spending Breakdown (SpendingReport): the ring's card, the findings under it, and the ranked list beside them. */
function SpendingSkeleton({ by }: { by: 'category' | 'group' | 'payee' }) {
  return (
    <div className="dd-spend-grid">
      <div className="dd-spend-main">
        <section className="dd-surface dd-spend-card dd-spend-ring-card">
          <div className="dd-spend-card-head">
            <Hero word="Total spending" />
            <div className="dd-rows-control dd-rows-tray dd-spend-lens">
              {LENSES.map(([id, word]) => (
                <button key={id} type="button" aria-pressed={id === by}>
                  {word}
                </button>
              ))}
            </div>
          </div>
          <div className="dd-ring">
            {/* SpendingRing's own track, before its arcs. */}
            <svg viewBox="-80 0 408 248" aria-hidden="true">
              <circle className="dd-ring-track" cx={124} cy={124} r={93.48} strokeWidth={41.04} fill="none" />
            </svg>
            <div className="dd-ring-centre">
              <span className="dd-ring-centre-label">Total spending</span>
              <span className="dd-ring-centre-figure">
                <Bar w="120px" h={22} />
              </span>
            </div>
          </div>
        </section>
        <section className="dd-surface dd-spend-card dd-spend-findings-card">
          <dl className="dd-spend-findings">
            {['Average a month', 'Average a day', `Most frequent ${by}`, 'Largest outflow'].map((word) => (
              <div key={word}>
                <dt>{word}</dt>
                <dd>
                  <span>
                    <Bar w="96px" h={14} />
                  </span>
                  <span className="dd-spend-finding-sub">
                    <Bar w="80px" />
                  </span>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="dd-surface dd-spend-card dd-spend-table">
        <table>
          <thead>
            <tr>
              <th>
                <span className="dd-spend-row-head">
                  <span>{LENSES.find(([id]) => id === by)?.[1]}</span>
                  <span>Total spending</span>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {[78, 62, 51, 40, 31, 24, 17, 11].map((w, i) => (
              <tr key={w}>
                <td>
                  <span className="dd-spend-row-head">
                    <span className="dd-spend-label">
                      <Bar w={`${96 + ((i * 7) % 5) * 16}px`} />
                    </span>
                    <span className="dd-spend-figure">
                      <Bar w="64px" />
                    </span>
                  </span>
                  <span className="dd-spend-barline">
                    <span className="dd-skel dd-skel-hbar" style={{ width: `${w}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>
                <span className="dd-spend-row-head">
                  <span>Total</span>
                  <span className="dd-spend-figure">
                    <Bar w="72px" />
                  </span>
                </span>
              </td>
            </tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
}

/** A report's headline: its word over its figure's bar. */
const Hero = ({ word }: { word?: string }) => (
  <div className="dd-spend-hero">
    <span className="dd-spend-hero-label">{word ?? <Bar w="110px" />}</span>
    <span className="dd-spend-hero-figure">
      <Bar w="150px" h={24} />
    </span>
  </div>
);

/** The other reports: a headline over a chart, in the page's card. */
function ChartSkeleton() {
  return (
    <section className="dd-surface dd-trends-card">
      <Hero />
      <div className="dd-skel-chart">
        {[46, 62, 38, 74, 55, 88, 67, 49, 80, 58, 70, 43].map((h) => (
          <span key={h} className="dd-skel" style={{ height: `${h}%` }} />
        ))}
      </div>
    </section>
  );
}
