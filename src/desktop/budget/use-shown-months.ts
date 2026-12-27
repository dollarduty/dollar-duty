// The months the Budget page shows: how many and which, the widths their columns get, and the selected one.
import { type RefObject, type SyntheticEvent, useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { BudgetView } from '../../engine/budget/session';
import { negativeFutureMonth } from '../../engine/budget/plan';
import { useKeptMonth } from '../data/kept-month';
import {
  clampFirstMonth,
  FIGURE_MIN,
  figureWidth,
  inspectedMonth,
  keptFirstMonth,
  monthCount,
  monthOfCell,
  namesWidth,
  PAGE_PADDING,
  shownMonths,
  tableMinWidth,
  visibleMonths,
} from '../model/budget-grid';
import { monthOf } from '../model/months';
import { arrivedMonth, forgetArrivedMonth, showMonth } from '../model/place';
import { publishMonths } from '../ui/commands';
import { useElementWidth } from '../ui/element-width';
import { revealSideways } from '../ui/reveal-sideways';
import { useMonthStep } from './month-step';
import { stored } from './stored';

const MONTHS_KEY = 'dd.desktop.budgetMonths';

/** `chipsWidth`, `actionsWidth`: what the corner over the names needs whole (BudgetCorner.tsx). */
export function useShownMonths(
  view: BudgetView,
  page: RefObject<HTMLDivElement | null>,
  chipsWidth: number,
  actionsWidth: number,
) {
  // The months chosen, kept in this browser; the page's width sets their columns' widths.
  const width = useElementWidth(page);
  const [most, setMostState] = useState(() => monthCount(stored(MONTHS_KEY)));
  // A change of how many months show keeps the selected month: in view (keptFirstMonth), and selected though it is no
  // longer this month's or the first's place to be (inspectedMonth).
  const setMost = (n: number) => {
    const next = shownMonths(n);
    const selected = inspected?.month;
    if (selected) {
      setChosenMonth(selected);
      if (next !== count) goTo(keptFirstMonth(view.months, first, selected, next), selected);
    }
    setMostState(n);
    try {
      localStorage.setItem(MONTHS_KEY, String(n));
    } catch {
      // Storage is blocked: the choice lasts the visit.
    }
  };
  const thisMonth = monthOf(view.today);
  // The month the phone view was on, when the person came from it (model/place.ts); else the one last used; else this month.
  const [keptMonth, keepMonth] = useKeptMonth(view.path, thisMonth);
  const [wanted, setWanted] = useState(() => arrivedMonth() ?? keptMonth ?? thisMonth);
  useEffect(() => keepMonth(wanted), [keepMonth, wanted]);
  // The month on show, for the link to the phone view; the month it sent is forgotten once drawn.
  useEffect(() => {
    forgetArrivedMonth();
    showMonth(wanted);
    return () => showMonth(null);
  }, [wanted]);
  // The month a strip click, an arrow or Today asked for, brought into view when the page is scrolled sideways (the
  // months don't all fit): a click names the month to see, so it never lands off-screen. Counted, so asking again for a
  // month already shown still scrolls to it.
  const [seek, setSeek] = useState<{ month: string; n: number } | null>(null);
  const goTo = useCallback((month: string, reveal = month) => {
    setWanted(month);
    setSeek((s) => ({ month: reveal, n: (s?.n ?? 0) + 1 }));
  }, []);
  useLayoutEffect(() => {
    if (!seek) return;
    // With the frame's own layout, not before it: asked for here, it laid the page out once more a step.
    const frame = requestAnimationFrame(() => {
      const head = page.current?.querySelector<HTMLElement>(`.dd-month-head[data-month="${seek.month}"]`);
      // Sideways only: the head is in the pinned header, and revealing it up and down too scrolled the table up by the
      // header's height on every page (reveal-sideways.ts).
      if (head) revealSideways(head, matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
    });
    return () => cancelAnimationFrame(frame);
  }, [seek, page]);
  // The names column is as wide as the corner needs, and NAMES_ROOMY where the page has room for it (namesRoom).
  const names = namesWidth(chipsWidth, actionsWidth, width);
  // The months chosen, whatever the window: where they don't fit, the page scrolls sideways under the names (shownMonths).
  const count = shownMonths(most);
  const first = clampFirstMonth(view.months, wanted, count) ?? thisMonth;
  const months = useMemo(() => visibleMonths(view.months, first, count), [view.months, first, count]);
  // A step to another month comes from where that month lies (month-step.ts).
  useMonthStep(first, count, page);
  // Each figure column's width, from the window alone: a figure wider than it ends in "…" (figureWidth).
  const figure = figureWidth(width, count, names);
  // What the page needs for one whole month beside the inspector, its padding too (budget.css .dd-budget-page): the
  // inspector is never dragged wider than leaves this (chrome.css .dd-panel).
  const pageLeast = tableMinWidth(1, FIGURE_MIN, names) + PAGE_PADDING;
  // The selected month, which the inspector and the filters read: the one last clicked or tabbed into, else this month while it is on the page, else the first
  // shown (inspectedMonth). With more than one month shown, its card wears the accent cap (MonthCard), the inspector open or
  // not (without this, it showed only while the inspector was open).
  const [chosenMonth, setChosenMonth] = useState<string | null>(null);
  const inspected = inspectedMonth(months, chosenMonth, thisMonth);
  // Money taken from the future: the first future month below zero is warned by the active month's Ready to Assign
  // (hidden on that month itself, whose own figure is already red). Back to the month itself is the month strip's way.
  const futureWarning = negativeFutureMonth(view.months, thisMonth, view.currency);
  const warningOn = futureWarning && inspected && inspected.month !== futureWarning.month ? inspected.month : null;
  const goToMonth = useCallback(
    (month: string) => {
      goTo(month, month);
      setChosenMonth(month);
    },
    [goTo],
  );
  const followMonth = (e: SyntheticEvent) => {
    const cell = (e.target as Element).closest?.('table.dd-budget td, table.dd-budget th');
    const row = cell?.parentElement;
    if (!cell || !row) return;
    const at = monthOfCell(
      Array.prototype.indexOf.call(row.children, cell) as number,
      cell.classList.contains('dd-month-head'),
    );
    const month = at === null ? undefined : months[at]?.month;
    if (month && month !== chosenMonth) setChosenMonth(month);
  };
  // The title bar's months button (MonthsButton.tsx) shows the choice and how many fit now, and changes the choice from here.
  useEffect(() => {
    publishMonths({ most, shown: count, choose: setMost });
  });
  useEffect(() => () => publishMonths(null), []);

  return {
    thisMonth,
    months,
    first,
    count,
    /** Shows from `month` on; `reveal`: the month asked for, scrolled to. */
    goTo,
    setWanted,
    setMost,
    inspected,
    setChosenMonth,
    goToMonth,
    /** A click or a Tab into a month's column selects it. */
    followMonth,
    /** The first month below zero, and the month it is warned on. */
    futureWarning,
    warningOn,
    names,
    figure,
    /** The least width of one whole month beside the inspector. */
    pageLeast,
  };
}

export type ShownMonths = ReturnType<typeof useShownMonths>;
