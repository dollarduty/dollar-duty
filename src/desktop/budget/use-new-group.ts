// Add group on the Budget page: its field, and the group it made, scrolled to and lit for a moment.
import { useEffect, useRef, useState } from 'react';
import type { BudgetView } from '../../engine/budget/session';
import { useChange } from '../data/context';
import { addedOne } from '../model/new-group';
import { focusBack } from '../ui/focus-back';

/** `reveal` clears a search or filter: the new group, which has no categories yet, would be filtered out of sight. */
export function useNewGroup(view: BudgetView, reveal: () => void) {
  const change = useChange();
  const [addingGroup, setAddingGroup] = useState(false);
  const openNewGroup = () => {
    reveal();
    setAddingGroup(true);
  };
  // Closed, focus goes back to what opened it: Add group, in the pinned header, so without scrolling (focus-back.ts).
  const closeNewGroup = () => {
    setAddingGroup(false);
    focusBack(() => document.querySelector<HTMLElement>('.dd-corner-add'), { preventScroll: true });
  };
  // The groups before an add, so the one it made can be found, scrolled to and lit for a moment.
  const addedFrom = useRef<string[] | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const addGroup = (name: string) => {
    addedFrom.current = view.groups.map((g) => g.id);
    const { saved } = change({ addGroup: { name } });
    if (!saved) addedFrom.current = null;
    return saved;
  };
  useEffect(() => {
    if (!addedFrom.current) return;
    const id = addedOne(
      addedFrom.current,
      view.groups.map((g) => g.id),
    );
    if (!id) return;
    addedFrom.current = null;
    setFresh(id);
    document.querySelector(`[data-group-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [view.groups]);
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(null), 1600);
    return () => clearTimeout(t);
  }, [fresh]);

  return {
    addingGroup,
    openNewGroup,
    closeNewGroup,
    addGroup,
    fresh,
  };
}
