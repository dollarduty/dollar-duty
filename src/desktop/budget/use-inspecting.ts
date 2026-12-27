// The Budget page's inspector: open or shut, and the categories picked for it to show.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BudgetView } from '../../engine/budget/session';
import type { Month } from '../../engine/budget/model';
import { hideOffer } from '../../engine/edit';
import { recalled, remember } from '../data/choices';
import { type PickedFrom, picksOpenInspector, withAll } from '../model/selection';
import { amountsHidden } from '../ui/amounts';
import { onToggleInspector, publishInspectorShown } from '../ui/commands';

const INSPECTOR_KEY = 'dd.desktop.inspector';
/** The categories picked, kept while the app is open: the page is left for a register and comes back to them. */
let keptPicked: readonly string[] = [];

export function useInspecting(view: BudgetView, inspected: Month | undefined, thisMonth: string) {
  // The inspector beside the months (Inspector.tsx): open or shut as chosen in this browser; a category picked opens it.
  // Each ask counts up, so picking again while it is open brings focus back to it.
  const [inspecting, setInspectingState] = useState(() => recalled(INSPECTOR_KEY));
  const setInspecting = (on: boolean) => {
    setInspectingState(on);
    remember(INSPECTOR_KEY, on);
  };
  // The categories picked, in the order picked (model/selection.ts): a name's click picks it alone, the checkboxes add
  // and take away. The rows show what is picked whether the inspector is open or not (a checkbox leaves a shut one shut,
  // picksOpenInspector, so hiding the picks with it made a box's click do nothing to be seen); the inspector, when open,
  // shows one, or what several add up to.
  // Kept while the app is open (keptPicked), so going to an account's register and back finds them still picked.
  const [picked, setPickedState] = useState<readonly string[]>(() => keptPicked);
  const setPicked = useCallback((next: readonly string[] | ((p: readonly string[]) => readonly string[])) => {
    setPickedState((p) => {
      keptPicked = typeof next === 'function' ? next(p) : next;
      return keptPicked;
    });
  }, []);
  const [asked, setAsked] = useState(0);
  const showPicked = useCallback(() => {
    setInspectingState(true);
    remember(INSPECTOR_KEY, true);
  }, []);
  const inspect = useCallback(
    (id: string) => {
      setPicked([id]);
      showPicked();
      setAsked((n) => n + 1);
    },
    [showPicked, setPicked],
  );
  // As YNAB's row click: picked alone and shown in the inspector, the focus left where the click put it.
  // Picked from a figure or the Available pill, a shut inspector stays shut (picksOpenInspector).
  const select = useCallback(
    (id: string, from: PickedFrom) => {
      setPicked((p) => (p.length === 1 && p[0] === id ? p : [id]));
      if (picksOpenInspector(from)) showPicked();
    },
    [showPicked, setPicked],
  );
  // A checkbox keeps the focus where it is (the next box is a Tab away), so an open inspector follows without taking it;
  // a shut one stays shut (picksOpenInspector).
  const pick = useCallback(
    (ids: readonly string[], on: boolean) => {
      setPicked((p) => withAll(p, ids, on));
    },
    [setPicked],
  );
  // Read when a name's menu asks, so the names aren't drawn again for each change of month or figure.
  const hiding = useRef({ view, month: inspected?.month ?? thisMonth });
  hiding.current = { view, month: inspected?.month ?? thisMonth };
  const asksHide = useCallback(
    (what: Parameters<typeof hideOffer>[2]) =>
      hideOffer(
        hiding.current.view,
        hiding.current.month,
        what,
        amountsHidden() ? () => '•••••' : hiding.current.view.currency.format,
      ),
    [],
  );
  const inspectContext = useMemo(() => ({ inspect, select, pick, asksHide }), [inspect, select, pick, asksHide]);
  const pickedContext = useMemo(() => ({ selected: picked, month: inspected?.month }), [picked, inspected?.month]);
  // Shows or hides the inspector: the panel button over the names.
  const toggleInspector = () => {
    setInspecting(!inspecting);
    if (!inspecting) setAsked((n) => n + 1);
  };
  // The title bar's Inspector button (Titlebar.tsx) shows whether it is showing, and asks here to turn it over.
  useEffect(() => {
    publishInspectorShown(inspecting);
  }, [inspecting]);
  useEffect(() => () => publishInspectorShown(null), []);
  const toggleRef = useRef(toggleInspector);
  toggleRef.current = toggleInspector;
  useEffect(() => onToggleInspector(() => toggleRef.current()), []);

  return {
    inspecting,
    setInspecting,
    picked,
    setPicked,
    /** Counts up with each ask to look at a category, which brings the focus to it. */
    asked,
    inspectContext,
    pickedContext,
  };
}
