// The category table's checkboxes: a category's, a group's and every category's, and picking a run with Shift.
import { memo, useLayoutEffect, useRef } from 'react';
import { useInspect, usePicked } from './Inspector';
import { groupBoxPicks, groupState } from '../model/selection';

/**
 * A checkbox in the names' column, as new YNAB's: a category's adds it to the categories picked or takes it away; a
 * group's picks all its categories listed when none are, and otherwise clears them; it shows mixed while some are. The inspector shows what is picked.
 */
export function PickBox({
  label,
  state,
  onChange,
}: {
  label: string;
  state: 'all' | 'some' | 'none';
  onChange: (box: HTMLInputElement, shift: boolean) => void;
}) {
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.indeterminate = state === 'some';
  }, [state]);
  // A checkbox's change comes from its click (by mouse, or Space), which says whether Shift was held.
  // Wrapped in its label, so the 24px square around the 14px box picks too (WCAG 2.5.8 target size).
  return (
    <label className="dd-pick-hit">
      <input
        ref={box}
        type="checkbox"
        className="dd-pick"
        aria-label={label}
        checked={state === 'all'}
        onChange={(e) => onChange(e.currentTarget, (e.nativeEvent as MouseEvent).shiftKey === true)}
      />
    </label>
  );
}

/**
 * Shift with a category's box or name picks every category from the one last picked or unpicked without Shift (the
 * anchor, kept on the table) to this one, in the order the table lists them, as new YNAB's does (audit P1-5). Null when
 * there is no anchor still listed, and the category is toggled alone.
 */
function pickedRange(from: Element, id: string): string[] | null {
  const table = from.closest('table');
  const anchor = table?.dataset.pickAnchor;
  if (!table || !anchor || anchor === id) return null;
  const ids = [...table.querySelectorAll<HTMLElement>('tr[data-category-row]')].map((r) => r.dataset.categoryRow ?? '');
  const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)];
  if (a < 0 || b < 0) return null;
  return ids.slice(Math.min(a, b), Math.max(a, b) + 1);
}
export function setPickAnchor(from: Element, id: string) {
  const table = from.closest('table');
  if (table) table.dataset.pickAnchor = id;
}

/** Picks a category or takes its pick away; with Shift, every one from the last picked to it. */
export function pickRow(
  pick: (ids: readonly string[], on: boolean) => void,
  id: string,
  picked: boolean,
  from: Element,
  shift: boolean,
) {
  const range = shift ? pickedRange(from, id) : null;
  if (range) return pick(range, true);
  setPickAnchor(from, id);
  pick([id], !picked);
}

/** A category's box, drawn again only when it is picked or let go: React writes a checkbox's type and name afresh on every redraw, and the browser restyles its row for it. */
export const CategoryPick = memo(function CategoryPick({
  id,
  name,
  picked,
}: {
  id: string;
  name: string;
  picked: boolean;
}) {
  const { pick } = useInspect();
  return (
    <PickBox
      label={`Select ${name}`}
      state={picked ? 'all' : 'none'}
      onChange={(box, shift) => pickRow(pick, id, picked, box, shift)}
    />
  );
});

export function GroupPick({ name, ids }: { name: string; ids: string[] }) {
  const { pick } = useInspect();
  const { selected } = usePicked();
  const state = groupState(selected, ids);
  if (!ids.length) return null;
  return (
    <PickBox
      label={`Select every category in ${name}`}
      state={state}
      onChange={() => pick(ids, groupBoxPicks(state))}
    />
  );
}

/** The names' column head's box: every category listed, or none; mixed while some are. */
export function AllPick({ ids }: { ids: string[] }) {
  const { pick } = useInspect();
  const { selected } = usePicked();
  const state = groupState(selected, ids);
  if (!ids.length) return null;
  return <PickBox label="Select every category" state={state} onChange={() => pick(ids, groupBoxPicks(state))} />;
}
