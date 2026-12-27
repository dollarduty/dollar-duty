// The number pad that budgets a category from its row: what is being typed, keeping it, and the pad itself.
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Category, Month } from '../../../engine/budget/model';
import type { Change } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import { budgetChange, categoryFills, onPad } from '../../../engine/edit';
import { SlideUp, useBack } from '../../kit';
import { BAR_BACK } from '../../kit/bar-back';
import { BudgetKeypad } from './budget-keypad';
import { categoryMenuIcons as icons } from './category-menu';
import type { PlanSheet } from './plan-sheet';
import type { MonthSource } from './use-month-rows';

export function useBudgetPad(view: MonthSource, summary: Month, onChange: (change: Change) => Saved | undefined) {
  const { month } = summary;
  const [editing, setEditing] = useState<{ category: Category; text: string; fresh: boolean } | null>(null);
  // When the pad goes, by Done, Cancel or a job over it, the tab bar under it comes back (tab-bar-motion.ts).
  const padOpen = Boolean(editing);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !padOpen) document.dispatchEvent(new Event(BAR_BACK));
    wasOpen.current = padOpen;
  }, [padOpen]);
  const commit = () => {
    if (!editing) return;
    // An amount that is not a sum is dropped; one that is no change changes nothing.
    const change = budgetChange(
      editing.text,
      summary.categories[editing.category.id]?.[0] ?? 0,
      month,
      editing.category.id,
      onPad(view.currency),
      false,
      view.rules,
    );
    if (change && change !== 'invalid') onChange(change);
    setEditing(null);
  };
  // Back puts the number pad away as it does a keyboard: what was typed stays.
  useBack(padOpen, commit);
  // While the number pad slides away it keeps showing the category it was for.
  const lastEditing = useRef(editing);
  if (editing) lastEditing.current = editing;
  const shownEditing = editing ?? lastEditing.current;
  return { editing, setEditing, shownEditing, commit };
}

export function BudgetPad({
  pad,
  elementRef,
  view,
  summary,
  money,
  onChange,
  onSheet,
}: {
  pad: ReturnType<typeof useBudgetPad>;
  elementRef: RefObject<HTMLDivElement | null>;
  view: MonthSource;
  summary: Month;
  money: (n: number) => string;
  onChange: (change: Change) => Saved | undefined;
  onSheet: (sheet: PlanSheet) => void;
}) {
  const { editing, setEditing, shownEditing, commit } = pad;
  const { months } = view;
  const { month } = summary;
  // Desktop's quick budget for the category being budgeted, from what it holds now: worked out once per category. On
  // new YNAB's rules, new YNAB's Auto-Assign for it, as desktop's cell menu offers it.
  const fillsFor = shownEditing?.category.id;
  const fills = useMemo(
    () =>
      !fillsFor
        ? []
        : categoryFills(
            {
              months,
              categories: view.categories,
              accounts: view.accounts ?? [],
              rules: view.rules,
              currency: view.currency,
              today: view.today,
            },
            month,
            fillsFor,
          ),
    [fillsFor, months, month, view.today, view.currency, view.categories, view.accounts, view.rules],
  );
  return createPortal(
    <SlideUp open={Boolean(editing)} className="keypad" elementRef={elementRef}>
      {shownEditing && (
        <BudgetKeypad
          text={shownEditing.text}
          fresh={shownEditing.fresh}
          currency={view.currency}
          name={shownEditing.category.name}
          current={summary.categories[shownEditing.category.id]}
          fills={fills}
          money={money}
          onChange={(text) => editing && setEditing({ ...editing, text, fresh: false })}
          onDone={commit}
          onCancel={() => setEditing(null)}
          onOverspending={
            view.rules === 'nynab'
              ? undefined
              : (overspending) => onChange({ overspending, month, categoryId: shownEditing.category.id })
          }
          actions={[
            {
              label: 'Move Money',
              icon: icons.move,
              onSelect: () => {
                const c = shownEditing.category;
                commit();
                onSheet({ kind: 'move', month, category: c, categories: summary.categories, money, onMove: onChange });
              },
            },
            {
              label: 'Details',
              icon: icons.details,
              onSelect: () => {
                const c = shownEditing.category;
                commit();
                onSheet({ kind: 'transactions', month, category: c });
              },
            },
          ]}
        />
      )}
    </SlideUp>,
    document.body,
  );
}
