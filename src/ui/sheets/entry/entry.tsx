// Adding or changing a transaction: a sheet, like iOS's own (Calendar's New Event), with the amount
// on top and an inset grouped form. Payee, Category and Account push their own pages inside the sheet,
// and swipe back. The sheet slides up, and closes by ✕, by Save, or by dragging it down.
import { useRef, useState } from 'react';
import { applyTillKey, CloseButton, NumberKeys, SlideUp } from '../../kit';
import { onPad, typedSum } from '../../../engine/edit';
import { useDevice, useOpenBudget } from '../../context';
import { AddAccountSheet } from './add-account-sheet';
import { ScheduleActions, TransactionActions } from './entry-actions';
import { EntryAmount } from './entry-amount';
import { EntryMain, EntryMarks, EntryRepeat } from './entry-details';
import { isPayment } from './entry-form';
import { EntryPage } from './entry-pages';
import { EntryQuestions } from './entry-questions';
import { type Entry, type EntryProps, useEntry } from './use-entry';

/** What the sheet is for, as its heading. */
function titleOf({ original, schedule, payment, form }: Entry): string {
  if (schedule) return 'Scheduled Transaction';
  if (original) return 'Edit Transaction';
  if (form.repeat) return 'New Scheduled Transaction';
  return payment && isPayment(form, payment) ? 'Record Payment' : 'New Transaction';
}

export function EntrySheet(props: EntryProps) {
  const { settings } = useDevice();
  const entry = useEntry(props);
  const { lists, original, schedule, form, dispatch, saveFailure } = entry;
  const { amountText, pages, padOpen } = form;
  const money = lists.currency;
  const title = titleOf(entry);
  if (lists.accounts.length === 0) return <NoAccounts entry={entry} title={title} />;

  return (
    <ios-sheet ref={entry.sheet} label={title}>
      <ios-nav-stack ref={entry.nav}>
        <CloseButton />
        <ios-page heading={title} className={padOpen ? 'with-pad' : 'with-save'}>
          <div className="ios-page-body">
            <EntryAmount entry={entry} />

            {/* The other side of a split's transfer line: its amount is the line's, changed in the split. */}
            {original?.splitLine && (
              <p className="ios-section-footer">
                One line of a split in{' '}
                {lists.accounts.find((a) => a.id === original.transferAccountId)?.name ?? 'another account'}. Change its
                amount, or delete it, in that split.
              </p>
            )}

            {saveFailure && (
              <p className="entry-save-error" role="alert">
                {saveFailure}
              </p>
            )}

            <EntryMain entry={entry} />
            <EntryMarks entry={entry} flags={props.flags} />
            {(!original || schedule) && <EntryRepeat entry={entry} />}
            {schedule && <ScheduleActions entry={entry} schedule={schedule} />}
            <TransactionActions entry={entry} />
          </div>
        </ios-page>

        {pages.map((page) => (
          <EntryPage key={page} entry={entry} page={page} flags={props.flags} />
        ))}
      </ios-nav-stack>

      {/* Save floats at the bottom right, under the thumb; it appears once Done has closed the number pad. */}
      {pages.length === 0 && (
        <button
          type="button"
          className={padOpen ? 'entry-save away' : 'entry-save'}
          aria-label="Save"
          aria-hidden={padOpen}
          tabIndex={padOpen ? -1 : 0}
          disabled={!entry.derived.valid}
          onClick={() => entry.save()}
        >
          Save
        </button>
      )}

      <SlideUp open={padOpen} className="entry-pad">
        <NumberKeys
          onKey={(key) =>
            dispatch({
              type: 'amount',
              text: applyTillKey(amountText, key, money.digits, (t) => typedSum(t, onPad(money))),
            })
          }
          onDone={() => dispatch({ type: 'pad', open: false })}
          doneDisabled={typedSum(amountText, onPad(money)) === null}
          haptics={settings.prefs.get().haptics}
          maths={settings.prefs.get().mathKeys}
        />
      </SlideUp>

      <EntryQuestions entry={entry} />
    </ios-sheet>
  );
}

/** A new transaction needs an account: the sheet offers Add Account instead of a form with no account to pick. */
function NoAccounts({ entry, title }: { entry: Entry; title: string }) {
  const { lists, sheet } = entry;
  const budget = useOpenBudget();
  const [addingAccount, setAddingAccount] = useState(false);
  const addedAccount = useRef(false);
  return (
    <>
      <ios-sheet ref={sheet} label={title}>
        <ios-nav-stack ref={entry.nav}>
          <CloseButton />
          <ios-page heading={title}>
            <div className="ios-page-body">
              <div className="ios-empty">
                <strong>Add an account first</strong>
                <span>Transactions are kept in accounts.</span>
                <button type="button" className="ios-empty-button" onClick={() => setAddingAccount(true)}>
                  Add account
                </button>
              </div>
            </div>
          </ios-page>
        </ios-nav-stack>
      </ios-sheet>
      {addingAccount && (
        <AddAccountSheet
          currency={lists.currency}
          rules={lists.rules}
          taken={[...lists.accounts, ...(lists.hiddenAccounts ?? [])].map((a) => a.name)}
          onAdd={(change) => {
            const saved = budget.change(change);
            if (saved.saved) addedAccount.current = true;
            return saved;
          }}
          onClose={() => {
            setAddingAccount(false);
            if (addedAccount.current) sheet.current?.close();
          }}
        />
      )}
    </>
  );
}
