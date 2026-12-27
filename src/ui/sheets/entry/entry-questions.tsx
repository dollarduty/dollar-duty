// What the entry sheet asks before it goes on: discarding, saving with no category, changing what is reconciled, deleting.
import { RECONCILED_MOVE } from '../../../engine/words/receipt';
import { ActionSheet } from '../../kit';
import type { Entry } from './use-entry';

export function EntryQuestions({ entry }: { entry: Entry }) {
  const {
    original,
    schedule,
    dispatch,
    push,
    save,
    keep,
    dismiss,
    confirmDiscard,
    setConfirmDiscard,
    moveReconciled,
    setMoveReconciled,
  } = entry;
  const { confirmDelete, confirmNoCategory, confirmReconciled } = entry.form;
  return (
    <>
      <ActionSheet
        open={confirmDiscard}
        title="Discard this transaction?"
        action="Discard Changes"
        onAction={() => {
          setConfirmDiscard(false);
          dismiss();
        }}
        onCancel={() => setConfirmDiscard(false)}
      />

      <ActionSheet
        open={confirmNoCategory}
        title="This transaction has no category."
        action="Save Without Category"
        other={{
          label: 'Choose Category',
          run: () => {
            dispatch({ type: 'confirmNoCategory', open: false });
            push('category');
          },
        }}
        onAction={() => {
          dispatch({ type: 'confirmNoCategory', open: false });
          save('noCategory');
        }}
        onCancel={() => dispatch({ type: 'confirmNoCategory', open: false })}
      />

      <ActionSheet
        open={confirmReconciled}
        title="This transaction has already been reconciled. Do you still want to save this change?"
        action="Save Anyway"
        onAction={() => {
          dispatch({ type: 'confirmReconciled', open: false });
          save('reconciled');
        }}
        onCancel={() => dispatch({ type: 'confirmReconciled', open: false })}
      />

      <ActionSheet
        open={moveReconciled !== null}
        title={RECONCILED_MOVE}
        action="Move It"
        onAction={() => {
          const ask = moveReconciled;
          setMoveReconciled(null);
          if (ask?.saving) save('move');
          else if (original && ask) keep({ moveTo: ask.to, ids: [original.id] });
        }}
        onCancel={() => setMoveReconciled(null)}
      />

      {original && (
        <ActionSheet
          open={confirmDelete}
          title={
            schedule
              ? undefined
              : original.reconciled
                ? 'This transaction has already been reconciled.'
                : original.transferAccountId
                  ? 'This deletes both sides of the transfer.'
                  : undefined
          }
          action={schedule ? 'Delete Scheduled Transaction' : 'Delete Transaction'}
          onAction={() => {
            dispatch({ type: 'confirmDelete', open: false });
            keep(schedule ? { removeSchedule: schedule.id } : { remove: original.id });
          }}
          onCancel={() => dispatch({ type: 'confirmDelete', open: false })}
        />
      )}
    </>
  );
}
