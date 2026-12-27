// The Budget tab while its budget is still being read: what it can draw meanwhile, and keeping a copy for the next open.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import { useDevice } from '../../context';
import { lastSeenBudget, lastSeenStore } from '../../context/last-seen';
import { chooseMonth } from './budget-view';
import { currentMonth } from './months';

export function useOpening(view: BudgetView, month: string | undefined, pickedMonth: string | null) {
  const { settings } = useDevice();
  const ready = Boolean(view.loaded && month);
  const { status } = view;
  // Until the budget is read (a few hundred ms from this phone's copy), the month this phone showed last, with a bar for
  // each figure (last-seen.ts). Not while the load has a problem to show, nor on a first open: there is no copy yet.
  const seenStore = useMemo(() => lastSeenStore(settings), [settings]);
  const seen = useMemo(() => (view.loaded ? null : seenStore.budget(view.path)), [seenStore, view.loaded, view.path]);
  const pending = !view.loaded && seen !== null && status.kind !== 'error' && !status.problem ? seen : null;
  // The first open of a budget on this phone: nothing kept yet, so generic rows and how far the read is (first-open.tsx).
  const firstOpen =
    !view.loaded &&
    !pending &&
    status.problem?.kind !== 'failed' &&
    status.problem?.kind !== 'unreadable' &&
    status.problem?.kind !== 'unsupported-browser' &&
    status.problem?.kind !== 'choose-device';
  const shownMonth = month ?? (pending ? pending.month : firstOpen ? currentMonth(view.today) : null);
  // Partway through a first open, the budget's groups and categories from its full file (session.ts progressOf).
  const outline = firstOpen && status.progress?.step === 'changes' ? status.progress.outline : undefined;
  // The figures fade in once, as they replace the bars.
  const [arriving, setArriving] = useState(false);
  const wasPending = useRef(false);
  useEffect(() => {
    if (pending) wasPending.current = true;
    else if (ready && wasPending.current) {
      wasPending.current = false;
      setArriving(true);
      const t = window.setTimeout(() => setArriving(false), 600);
      return () => clearTimeout(t);
    }
  }, [pending, ready]);
  // The month the next open lands on is kept for it, once the screen has settled.
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => {
      const landing = chooseMonth(view.months, pickedMonth, currentMonth(view.today));
      const kept = landing ? lastSeenBudget(view, landing) : null;
      if (kept) seenStore.keepBudget(view.path, view.currency, kept);
    }, 500);
    return () => clearTimeout(t);
  }, [ready, view, seenStore, pickedMonth]);
  return { pending, firstOpen, shownMonth, outline, arriving };
}
