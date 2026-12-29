// The categories' search: its words, and its field, which folds into an icon.
import { useCallback, useEffect, useState } from 'react';
import { onFind } from '../ui/commands';
import { focusBack } from '../ui/focus-back';

export function useCategorySearch() {
  const [search, setSearch] = useState('');
  // The search folds into an icon in the corner, beside Add group: its click, ⌘F, / and Edit → Find open the field in
  // that line and put the cursor in it; its ✕, Escape, or leaving it empty, folds it away again. On a short window the
  // line scrolls away with the cards (CategoryTable's useHeadLift); then the page goes back to its top first, so the
  // field is seen as it's typed in.
  const [searchOpen, setSearchOpen] = useState(false);
  const searching = searchOpen || search !== '';
  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLInputElement>('.dd-corner input[type="search"]');
      const scroller = field?.closest<HTMLElement>('.dd-budget-page');
      if (!field) return;
      if (scroller && field.getBoundingClientRect().top < scroller.getBoundingClientRect().top) scroller.scrollTop = 0;
      field.focus({ preventScroll: true });
    });
  }, []);

  // How wide the field was as it folded: it shrinks from there into the icon (budget.css dd-search-fold).
  const [foldedFrom, setFoldedFrom] = useState(0);
  const [foldedWords, setFoldedWords] = useState('');
  const fold = useCallback(() => {
    const field = document.querySelector<HTMLElement>('.dd-corner-search');
    if (field) {
      const input = field.querySelector('input');
      setFoldedFrom(field.offsetWidth);
      setFoldedWords(input?.value || input?.placeholder || '');
    }
    setSearchOpen(false);
  }, []);

  // The close button, or Escape in an empty field, folds it away and gives the keyboard back to the icon that opened it.
  const foldSearch = useCallback(() => {
    setSearch('');
    fold();
    // In the pinned header, so without scrolling (focus-back.ts).
    focusBack(() => document.querySelector<HTMLElement>('.dd-corner-find'), { preventScroll: true });
  }, [fold]);

  // Find (commands.ts): the same as ⌘F.
  useEffect(() => onFind(openSearch), [openSearch]);

  return {
    search,
    setSearch,
    /** The field is open. */
    searching,
    openSearch,
    foldSearch,
    foldedFrom,
    /** What the field said as it folded: fades as it shrinks. */
    foldedWords,
    /** Left empty, the field folds away. */
    leaveSearch: () => search === '' && fold(),
  };
}

export type CategorySearch = ReturnType<typeof useCategorySearch>;
