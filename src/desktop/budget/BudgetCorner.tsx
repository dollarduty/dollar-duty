// The corner over the Budget page's names, beside the month cards: what acts on the categories, and at the foot of it the
// names' own column head with its two controls.
import { type CSSProperties, useLayoutEffect, useRef } from 'react';
import { useOpenBudget, useView } from '../data/context';
import { keyLabel } from '../model/menubar';
import { actionsLeast } from '../model/budget-grid';
import { redoTarget, undoButtonText, undoTarget } from '../model/undo';
import { Button, Icon, Tooltip } from '../kit';
import { SearchBox } from '../ui/SearchBox';
import { BudgetFilter } from './BudgetFilter';
import type { RowMode } from './MonthPicker';
import type { MovesPopover } from './RecentMoves';
import type { CategorySearch } from './use-category-search';
import type { Listed } from './use-listed';
import type { ViewDialog } from './ViewDialogs';
import { slidePressed } from '../ui/sliding';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

interface CornerProps {
  list: Listed;
  find: CategorySearch;
  moves: MovesPopover;
  /** The selected month, named on the filter while more than one is shown. */
  monthNamed: string | undefined;
  addingGroup: boolean;
  onAddGroup: () => void;
  onViewDialog: (dialog: ViewDialog) => void;
  /** What each line needs to be drawn whole: the names column is never narrower. */
  onChipsWidth: (width: number) => void;
  onActionsWidth: (set: (was: number) => number) => void;
}

/**
 * Two lines with a line between: the filter's chips on the first, those that don't fit going into More; under it Add
 * group, Undo, Redo and Recent Moves at the start and the search's icon at the end. An open search takes what room the
 * second line has, a quiet field. On a short window the corner scrolls away with the cards.
 */
export function BudgetCorner({
  list,
  find,
  moves,
  monthNamed,
  addingGroup,
  onAddGroup,
  onViewDialog,
  onChipsWidth,
  onActionsWidth,
}: CornerProps) {
  const view = useView();
  const open = useOpenBudget();
  const { search, setSearch, searching } = find;
  const actionsLine = useRef<HTMLDivElement>(null);
  // The actions line's least, measured as drawn, again as the text size or its words change. Not while searching: the
  // field takes what room there is, and the line is back to its icon after.
  useLayoutEffect(() => {
    const line = actionsLine.current;
    if (!line || searching) return;
    const measure = () => {
      const s = getComputedStyle(line);
      const parts = [...line.children].filter((el) => getComputedStyle(el).position !== 'absolute');
      const least = actionsLeast(
        parts.map((el) => el.getBoundingClientRect().width),
        0,
        Number.parseFloat(s.columnGap) || 0,
        (Number.parseFloat(s.marginInlineStart) || 0) + (Number.parseFloat(s.marginInlineEnd) || 0),
      );
      onActionsWidth((was) => (Math.abs(was - least) < 0.5 ? was : least));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    for (const el of line.children) sizes.observe(el, { box: 'border-box' });
    return () => sizes.disconnect();
  }, [searching, onActionsWidth]);

  // Undo and Redo where the budget is changed, as new YNAB has them over its categories: each names what it takes back,
  // as Edit's items do, and keeps its key (⌘Z, ⇧⌘Z: Titlebar.tsx). Greyed when there is nothing to take back.
  const undoId = undoTarget(view.history);
  const redoId = redoTarget(view.history);
  const labelOf = (id: string | null) => (id ? (view.history.find((h) => h.id === id)?.label ?? '') : null);
  const undoText = undoButtonText('Undo', labelOf(undoId), keyLabel('Z', MAC));
  const redoText = undoButtonText('Redo', labelOf(redoId), keyLabel('Z', MAC, true));
  return (
    <div className="dd-corner-box">
      <div className="dd-corner-line">
        <BudgetFilter
          filter={list.choice}
          onFilter={list.setFilter}
          overspent={list.overspent}
          month={monthNamed}
          targets={list.hasTargets}
          custom={view.customViews}
          groups={view.groups}
          onNewView={() => onViewDialog({ kind: 'new' })}
          onEditView={(v) => onViewDialog({ kind: 'edit', view: v })}
          onManageViews={() => onViewDialog({ kind: 'manage' })}
          onLeading={onChipsWidth}
        />
      </div>
      {/* Searching keeps Add group, Undo, Redo and Recent Moves, and the field grows out of the search icon's place. */}
      <div ref={actionsLine} className="dd-corner-actions-line" data-searching={searching || undefined}>
        <Button
          variant="bare"
          className="dd-corner-add"
          aria-label="Add group"
          aria-expanded={addingGroup}
          data-open={addingGroup || undefined}
          onPress={onAddGroup}
        >
          <Icon name="add" size={16} />
          <span className="dd-add-text">Add group</span>
        </Button>
        {/* Icons alone at every width, their tooltips and names saying the rest: words that came and went with the names'
              column's room changed the toolbar whenever the inspector opened or shut. */}
        <span className="dd-corner-undo" data-searching={searching || undefined}>
          <Tooltip text={undoText}>
            <Button
              variant="bare"
              className="dd-tool"
              aria-label={undoText}
              isDisabled={!undoId}
              onPress={() => undoId && open.undoOrRedo(undoId)}
            >
              <Icon name="undo" size={16} />
            </Button>
          </Tooltip>
          <Tooltip text={redoText}>
            <Button
              variant="bare"
              className="dd-tool"
              aria-label={redoText}
              isDisabled={!redoId}
              onPress={() => redoId && open.undoOrRedo(redoId)}
            >
              <Icon name="redo" size={16} />
            </Button>
          </Tooltip>
          <Tooltip text="Recent Moves">
            <Button
              ref={moves.button}
              variant="bare"
              className="dd-tool"
              aria-label="Recent Moves"
              aria-haspopup="dialog"
              aria-expanded={moves.all}
              onPress={moves.toggleAll}
            >
              <Icon name="history" size={16} />
            </Button>
          </Tooltip>
        </span>
        {searching ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: not a control; focus leaving the field and its close button folds an empty search
          <div
            className="dd-corner-search"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) find.leaveSearch();
            }}
          >
            <SearchBox
              register="all"
              query={search}
              onQuery={setSearch}
              label="Search categories"
              placeholder="Search categories"
              suggest={false}
              width="100%"
              corner
              onDismiss={find.foldSearch}
            />
            <span className="dd-corner-search-close">
              <Tooltip text="Close search">
                <Button variant="bare" className="dd-tool" aria-label="Close search" onPress={find.foldSearch}>
                  <Icon name="close" size={12} />
                </Button>
              </Tooltip>
            </span>
          </div>
        ) : (
          <Tooltip text={`Search categories (${keyLabel('F', MAC)})`}>
            <Button
              variant="bare"
              className="dd-tool dd-corner-find"
              aria-label="Search categories"
              data-folded={find.foldedFrom > 0 || undefined}
              style={{ '--dd-search-was': `${find.foldedFrom}px` } as CSSProperties}
              onPress={find.openSearch}
            >
              {find.foldedFrom > 0 && (
                <span className="dd-corner-find-ghost" aria-hidden="true">
                  <span>{find.foldedWords}</span>
                  <Icon name="close" size={12} />
                </span>
              )}
              <Icon name="search" size={16} />
            </Button>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/** The rows' switch: each way the rows are drawn, its icon and its name. */
export const ROW_MODES = [
  ['bars', 'bars-on', 'Progress bars'],
  ['plain', 'rows', 'Rows'],
  ['compact', 'compact', 'Compact'],
] as const;

/** At the end of the names' column head: how the rows are drawn, one of three, as new YNAB's switch is. */
export function RowsControl({ mode, onMode }: { mode: RowMode; onMode: (mode: RowMode) => void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control, not a form's fieldset
    <div className="dd-rows-control dd-rows-tray" ref={slidePressed} role="group" aria-label="Rows">
      {ROW_MODES.map(([m, icon, label]) => (
        <button
          key={m}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={mode === m}
          onClick={() => m !== mode && onMode(m)}
        >
          <Icon name={icon} size={12} />
        </button>
      ))}
    </div>
  );
}

/** At its start, one chevron that does what's needed: shut every group while most are open, else open them all. */
export function FoldAll({ collapseAll, onFold }: { collapseAll: boolean; onFold: (shut: boolean) => void }) {
  return (
    <button
      type="button"
      className="dd-fold-all"
      aria-label={collapseAll ? 'Collapse all' : 'Expand all'}
      title={`${collapseAll ? 'Collapse all' : 'Expand all'} (⌥-click a group’s arrow)`}
      aria-expanded={collapseAll}
      onClick={() => onFold(collapseAll)}
    >
      <Icon name="caret" size={10} style={{ transform: collapseAll ? undefined : 'rotate(-90deg)' }} />
    </button>
  );
}
