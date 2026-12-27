// The Budget page in YNAB 4's layout on Actual's envelope budget (desktop-client/src/components/budget) and the YNAB 4
// engine: as many months side by side as fit the page's width, up to the choice kept per device (three until fewer are
// chosen), each month a panel of its own with its card on top (MonthCard: the date, Available to Budget as a big figure,
// the note, Quick Budget; the figure opens what it is made of), under YNAB 4's month strip. Everything that acts on the categories sits
// in the corner over their names; everything that acts on a month sits on its card. The header is the table's own
// (CategoryTable), so it lines up with the columns without being measured.
// A budgeted cell is typed into in place; an Available amount opens Actual's balance menu (transfer, cover, overspending).
// Every number is the engine's; only a master category's totals are added up (model/budget-grid.ts). Every figure carries
// the budget's own symbol, as the phone's do.
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useView } from '../data/context';
import { recalled, remember } from '../data/choices';
import { useProgressBars } from '../data/progress-bars';
import { clampFirstMonth } from '../model/budget-grid';
import { monthName } from '../model/months';
import { BUDGET_SIZES_KEY } from '../model/reading-skeleton';
import { Button, Icon } from '../kit';
import { InTitlebar } from '../ui/InTitlebar';
import { BudgetCorner, FoldAll, RowsControl } from './BudgetCorner';
import { CategoryTable } from './CategoryTable';
import { InspectContext, Inspector, PickedContext } from './Inspector';
import { MonthCard } from './MonthCard';
import { MonthStrip, type RowMode } from './MonthPicker';
import { MovesContext, useMovesPopover } from './RecentMoves';
import { useScrollEdges } from './scroll-edges';
import { SearchFind } from './search-find';
import { useBudgetKeys } from './use-budget-keys';
import { useCategorySearch } from './use-category-search';
import { useInspecting } from './use-inspecting';
import { type Listed, useListed } from './use-listed';
import { useNewGroup } from './use-new-group';
import { useShownMonths } from './use-shown-months';
import { type ViewDialog, ViewDialogHost } from './ViewDialogs';

const COMPACT_KEY = 'dd.desktop.budgetCompact';

export function BudgetPage() {
  const view = useView();
  const page = useRef<HTMLDivElement>(null);
  // The names column's least width: wide enough for the filter's first two chips whole, at the reader's text size
  // (BudgetFilter), and for the actions line under them (BudgetCorner).
  const [chipsWidth, setChipsWidth] = useState(0);
  const [actionsWidth, setActionsWidth] = useState(0);
  const shown = useShownMonths(view, page, chipsWidth, actionsWidth);
  const { months, thisMonth, inspected } = shown;
  /** The selected month, while there are others on show to tell it from. */
  const several = months.length > 1 ? inspected : undefined;
  const find = useCategorySearch();
  const list = useListed(view, months, inspected, find.search, find.setSearch);
  const inspector = useInspecting(view, inspected, thisMonth);
  const rows = useRowMode();
  const moves = useMovesPopover();
  const [viewDialog, setViewDialog] = useState<ViewDialog | null>(null);
  const reveal = () => {
    if (list.narrowed) list.clearNarrowing();
  };
  const newGroup = useNewGroup(view, reveal);
  useBudgetKeys(shown, list, find, inspector);

  // Kept for the placeholder shown while a budget is read (app/Reading.tsx), so its columns are these to the pixel.
  useEffect(() => {
    if (!chipsWidth) return;
    try {
      localStorage.setItem(
        BUDGET_SIZES_KEY,
        JSON.stringify({
          chips: chipsWidth,
          actions: actionsWidth,
          dates: view.currency.dates,
          more: list.hasTargets || view.customViews.views.length > 0,
        }),
      );
    } catch {
      // Storage is blocked: the placeholder sizes its columns as a first visit's.
    }
  }, [chipsWidth, actionsWidth, view.currency.dates, list.hasTargets, view.customViews.views.length]);
  // Compact rows are shorter: the rows read the page's --dd-row (41px and a 1px line, or 30px when Compact is on).
  // The names column is sticky, so a month scrolled into view stops at its edge, not under it.
  const rowHeight = {
    '--dd-row': rows.compact ? '30px' : '41px',
    scrollPaddingInlineStart: shown.names,
  } as CSSProperties;
  // Shades at the months' edges while they scroll sideways (scroll-edges.ts).
  useScrollEdges(page);

  return (
    // One scroll area: the table's header sticks at its top as the rows scroll under it. Narrower than the table's least
    // width (model/budget-grid.ts tableMinWidth) it scrolls sideways too.
    <SearchFind.Provider value={find.search}>
      <InspectContext.Provider value={inspector.inspectContext}>
        <PickedContext.Provider value={inspector.pickedContext}>
          <MovesContext.Provider value={moves.context}>
            <div
              className="dd-budget-wrap"
              data-least-row=""
              style={{ '--dd-page-least': `${shown.pageLeast}px` } as CSSProperties}
            >
              <div className="dd-budget-pane">
                <div
                  ref={page}
                  className="dd-budget-page"
                  style={rowHeight}
                  data-scrollbar-in-padding=""
                  onPointerDownCapture={shown.followMonth}
                  onFocusCapture={shown.followMonth}
                >
                  <CategoryTable
                    rules={view.rules}
                    groups={list.groups}
                    uncategorized={list.uncategorized}
                    hidden={list.hiddenListed}
                    hiddenOpen={list.hiddenOpen}
                    onToggleHidden={list.toggleHidden}
                    months={months}
                    thisMonth={thisMonth}
                    figure={shown.figure}
                    names={shown.names}
                    bars={rows.withBars}
                    // A search shows what it finds, inside a shut group too; the groups stay as they were for after.
                    collapsed={list.shut}
                    onToggle={list.toggle}
                    addingGroup={newGroup.addingGroup}
                    groupNames={view.groups.map((g) => g.name)}
                    onAddGroup={newGroup.addGroup}
                    onCloseNewGroup={newGroup.closeNewGroup}
                    fresh={newGroup.fresh}
                    onReveal={reveal}
                    corner={
                      <BudgetCorner
                        list={list}
                        find={find}
                        moves={moves}
                        monthNamed={several ? monthName(several.month, view.currency.dates) : undefined}
                        addingGroup={newGroup.addingGroup}
                        onAddGroup={newGroup.openNewGroup}
                        onViewDialog={setViewDialog}
                        onChipsWidth={setChipsWidth}
                        onActionsWidth={setActionsWidth}
                      />
                    }
                    search={<PageWords />}
                    cornerActions={<FoldAll collapseAll={list.collapseAll} onFold={list.foldAll} />}
                    rowsControl={<RowsControl mode={rows.mode} onMode={rows.chooseMode} />}
                    monthHead={(m) => (
                      <MonthCard
                        month={m}
                        inspected={m.month === several?.month}
                        warning={shown.warningOn === m.month ? (shown.futureWarning ?? undefined) : undefined}
                        onShowMonth={shown.goToMonth}
                      />
                    )}
                    empty={
                      list.narrowed && list.listed === 0 ? (
                        <EmptyList list={list} month={several && monthName(several.month, view.currency.dates)} />
                      ) : undefined
                    }
                  />
                  {/* The month strip, in the title bar's start (Titlebar's slot), as macOS Calendar's Today and arrows are: the
          table's header no longer gives it a row of its own. */}
                  <InTitlebar>
                    <MonthStrip
                      first={shown.first}
                      count={months.length}
                      selected={inspected?.month}
                      current={thisMonth}
                      dates={view.currency.dates}
                      from={view.months[0]?.month ?? thisMonth}
                      to={view.months.at(-1)?.month ?? thisMonth}
                      landsAt={(m) => clampFirstMonth(view.months, m, months.length) ?? m}
                      // A month clicked, or picked, is the selected one too (its dot, its card's cap); the arrows only step.
                      onSelect={(m, reveal) => {
                        shown.goTo(m, reveal);
                        if (reveal === m) shown.setChosenMonth(m);
                      }}
                    />
                  </InTitlebar>
                  {/* Under a list a filter or search has cut down: how many show and what chose them, and the way back. */}
                  {list.narrowed && list.listed > 0 && (
                    <p className="dd-view-hint" role="note">
                      {list.words.hint}
                      <Button variant="bare" onPress={list.clearNarrowing}>
                        {list.words.clear}
                      </Button>
                    </p>
                  )}
                  {/* The count, read out as the list changes: nothing on screen says it where the field is. */}
                  <span role="status" className="dd-visually-hidden">
                    {list.narrowed ? list.words.say : ''}
                  </span>
                </div>
                {/* YNAB 4's: the scrollbar runs beside the rows alone. Over its strip beside the header, a box that carries the
        header's lines on to the edge (budget.css .dd-scroll-plug). */}
                <div className="dd-scroll-plug" aria-hidden="true" />
                {/* Months under the pinned names, and more past the far edge (scroll-edges.ts, budget.css .dd-edge-shade). */}
                <div className="dd-edge-shade dd-edge-start" aria-hidden="true" />
                <div className="dd-edge-shade dd-edge-end" aria-hidden="true" />
              </div>
              {inspector.inspecting && inspected && (
                <Inspector
                  month={inspected}
                  picked={inspector.picked}
                  asked={inspector.asked}
                  inView={list.viewed}
                  onPick={(id) => inspector.setPicked(id ? [id] : [])}
                  onClose={() => inspector.setInspecting(false)}
                />
              )}
              <ViewDialogHost
                dialog={viewDialog}
                targets={list.hasTargets}
                picked={inspector.picked}
                onDialog={setViewDialog}
                onChoose={list.setFilter}
              />
              {moves.popover}
            </div>
          </MovesContext.Provider>
        </PickedContext.Provider>
      </InspectContext.Provider>
    </SearchFind.Provider>
  );
}

/** How the rows are drawn: with progress bars, plain or compact, one at a time as YNAB's segmented control. */
function useRowMode() {
  const [bars, setBars] = useProgressBars();
  const [compact, setCompactState] = useState(() => recalled(COMPACT_KEY));
  const setCompact = (on: boolean) => {
    setCompactState(on);
    remember(COMPACT_KEY, on);
  };
  // The table scrolls, so the names keep the bars' room whatever the months, and the bars follow the chosen month (the one whose card wears the accent cap).
  const withBars = bars && !compact;
  // One row mode at a time, as YNAB's segmented control. Neither pressed means plain rows; pressing the pressed one again gives plain rows.
  const mode: RowMode = compact ? 'compact' : bars ? 'bars' : 'plain';
  const chooseMode = (m: RowMode) => {
    setCompact(m === 'compact');
    // Compact keeps the bars' choice for after (Compact draws none); plain rows let it go.
    if (m !== 'compact') setBars(m === 'bars');
  };
  return { compact, withBars, mode, chooseMode };
}

/** The page's heading, for screen readers (the names' column head says it to the eye), and where the table says what nothing on screen does (CategoryTable sayInBudget). */
function PageWords() {
  return (
    <>
      <h1 className="dd-visually-hidden">Categories</h1>
      <div id="dd-budget-say" role="status" className="dd-visually-hidden" />
    </>
  );
}

/** An empty list says why, and that no figure changed; nothing overspent is good news, said so. */
function EmptyList({ list, month }: { list: Listed; month?: string }) {
  const { allCovered, words, clearNarrowing } = list;
  return (
    <div className="dd-empty" data-tone={allCovered ? 'good' : undefined}>
      {allCovered ? (
        <>
          <Icon name="check-circle" size={22} className="dd-empty-icon" />
          <p>Nothing is overspent</p>
          <p className="why">Every category has money left or is at zero{month ? ` in ${month}` : ''}.</p>
        </>
      ) : (
        <>
          <p>No categories match.</p>
          <p className="why">{words.why}</p>
        </>
      )}
      <Button onPress={clearNarrowing}>{words.clear}</Button>
    </div>
  );
}
