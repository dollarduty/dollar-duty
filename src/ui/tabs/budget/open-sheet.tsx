// The sheet, or the question, open over the Budget tab: a note, moving money, assigning, a category's transactions.
import { useRef } from 'react';
import { createPortal } from 'react-dom';
import type { BudgetView, Saved } from '../../../engine/budget/session';
import { cardPayment } from '../../../engine/budget/plan';
import type { Change } from '../../../engine/budget/changes';
import { toBudgetWord } from '../../../engine/budget/model';
import { useOpenBudget } from '../../context';
import { ActionSheet } from '../../kit';
import { TransactionSheet } from '../../sheets/entry/add-transaction';
import { AssignSheet } from './assign-sheet';
import { MoveMoneySheet, NoteSheet, OverspentSheet } from './budget-sheets';
import { overspentCategories } from './budget-view';
import { CategoryTransactionsSheet } from './category-transactions-sheet';
import { EditCategoriesSheet } from './edit-categories-sheet';
import type { Confirm } from './edit-list';
import type { PlanSheet } from './plan-sheet';

export function OpenSheet({
  sheet,
  view,
  hidden,
  asksHide,
  onChange,
  onSheet,
}: {
  sheet: PlanSheet | null;
  view: BudgetView;
  /** Amounts are hidden. */
  hidden: boolean;
  asksHide: (change: Change) => Confirm | null;
  onChange: (change: Change) => Saved | undefined;
  onSheet: (sheet: PlanSheet | null) => void;
}) {
  const budget = useOpenBudget();
  const close = () => onSheet(null);
  return (
    <>
      {sheet?.kind === 'note' && (
        <NoteSheet title={sheet.title} note={sheet.note} onClose={close} onSave={sheet.onSave} />
      )}
      <PageConfirm
        confirm={sheet?.kind === 'confirm' ? sheet.confirm : null}
        asksHide={asksHide}
        onAsk={(confirm) => onSheet({ kind: 'confirm', confirm })}
        onChange={onChange}
        onClose={close}
      />
      {sheet?.kind === 'cover' && (
        <OverspentSheet
          items={overspentCategories(
            view.categories,
            view.months.find((m) => m.month === sheet.month)?.categories ?? {},
            view.hiddenCategories,
          )}
          currency={view.currency}
          onClose={close}
          onPick={(category) => {
            const inMonth = view.months.find((m) => m.month === sheet.month);
            onSheet({
              kind: 'move',
              month: sheet.month,
              category,
              categories: inMonth?.categories ?? {},
              money: (n) => (hidden ? '•••••' : view.currency.format(n)),
              onMove: onChange,
            });
          }}
        />
      )}
      {sheet?.kind === 'assign' && (
        <AssignSheet view={view} month={sheet.month} hidden={hidden} onChange={onChange} onClose={close} />
      )}
      {sheet?.kind === 'transactions' && (
        <CategoryTransactionsSheet
          budget={budget}
          view={view}
          month={sheet.month}
          category={sheet.category}
          startOnTarget={sheet.target}
          onChange={onChange}
          onClose={close}
        />
      )}
      {sheet?.kind === 'add' && <TransactionSheet categoryId={sheet.categoryId} onClose={close} />}
      {sheet?.kind === 'payment' && <TransactionSheet payment={cardPayment(view, sheet.cardId)} onClose={close} />}
      {sheet?.kind === 'editCategory' && (
        <EditCategoriesSheet
          groups={view.groups}
          hidden={view.hiddenCategories}
          asksHide={asksHide}
          startAt={sheet.id}
          onChange={onChange}
          onClose={close}
        />
      )}
      {sheet?.kind === 'move' && (
        <MoveMoneySheet
          lists={view}
          month={sheet.month}
          category={sheet.category}
          // The month as it is now: an amount typed in the pad is budgeted as the pad hands over to this sheet.
          categories={view.months.find((m) => m.month === sheet.month)?.categories ?? sheet.categories}
          toBudget={{
            name: toBudgetWord(view.rules, false),
            amount: view.months.find((m) => m.month === sheet.month)?.availableToBudget ?? 0,
          }}
          money={sheet.money}
          onClose={close}
          onMove={sheet.onMove}
        />
      )}
    </>
  );
}

/** A question asked over the page itself, not in a sheet: drawn on the body, over the tab bar. */
function PageConfirm({
  confirm,
  asksHide,
  onAsk,
  onChange,
  onClose,
}: {
  confirm: Confirm | null;
  asksHide: (change: Change) => Confirm | null;
  onAsk: (confirm: Confirm) => void;
  onChange: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  // While it slides away it keeps its words.
  const last = useRef(confirm);
  if (confirm) last.current = confirm;
  const shown = last.current;
  const make = (change: Change) => {
    // Hiding it instead of deleting it asks about its money, once.
    const ask = shown?.safe ? null : asksHide(change);
    if (ask) return onAsk(ask);
    onClose();
    onChange(change);
  };
  return createPortal(
    <div className="page-confirm">
      <ActionSheet
        open={confirm !== null}
        title={shown?.title}
        action={shown?.action ?? ''}
        safe={shown?.safe}
        other={shown?.hide && { label: shown.hide.label, run: () => shown.hide && make(shown.hide.change) }}
        onAction={() => shown && make(shown.change)}
        onCancel={onClose}
      />
    </div>,
    document.body,
  );
}
