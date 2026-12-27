// Edit Account, as desktop's account editor (AccountEditTooltip): the name, type and note, whether it is budgeted, Hide
// or Show, and Delete, which desktop allows only for an account with no transactions.
import { useRef, useState } from 'react';
import type { Account, AccountType } from '../../../engine/budget/model';
import type { AccountEdit, Change } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import {
  ActionSheet,
  ConfirmButton,
  type IosNavStack,
  type IosSheet,
  Section,
  useElementEvent,
  CloseButton,
} from '../../kit';
import { failureWords } from '../../../engine/words/problem';
import { accountNameProblem, TYPE_NAMES, TypePage } from '../../sheets/entry/add-account-sheet';

export function EditAccountSheet({
  account,
  taken,
  onSave,
  onClose,
}: {
  account: Account;
  taken: readonly string[];
  onSave: (change: Change) => Saved | undefined;
  onClose: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type as AccountType);
  const [note, setNote] = useState(account.note);
  const [onBudget, setOnBudget] = useState(account.onBudget);
  const [deleting, setDeleting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  useElementEvent(sheet, 'closed', onClose);
  useElementEvent(nav, 'pop', () => setPicking(false));
  // The other accounts' names as the sheet opened: its own, in any case, is never taken from it, and once saved the
  // new name must not read as another's while the sheet closes.
  const [others] = useState(() => taken.filter((t) => t.trim().toLowerCase() !== account.name.trim().toLowerCase()));
  const nameProblem = accountNameProblem(name, others);
  const done = (change: Change) => {
    const saved = onSave(change);
    if (saved?.saved === false) {
      setSaveProblem(failureWords(saved.problem));
      return false;
    }
    setSaveProblem('');
    sheet.current?.close();
    return true;
  };
  const save = (set: Partial<AccountEdit>) => done({ editAccount: account.id, set });
  return (
    <ios-sheet ref={sheet} label="Edit Account">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ConfirmButton
          label="Save"
          disabled={!!nameProblem}
          onClick={() => save({ name: name.trim(), type, note, onBudget })}
        />
        <ios-page heading="Edit Account">
          <div className="ios-page-body">
            <Section>
              <input
                className="ios-row ios-field"
                value={name}
                placeholder="Account Name"
                aria-label="Account Name"
                autoComplete="off"
                onInput={(e) => setName(e.currentTarget.value)}
              />
              <button type="button" className="ios-row" onClick={() => setPicking(true)}>
                <span className="ios-row-label grow">Type</span>
                <span className="ios-row-value">{TYPE_NAMES[type] ?? type}</span>
              </button>
              <label className="ios-row">
                <span className="ios-row-label grow">Budget Account</span>
                <input
                  type="checkbox"
                  {...{ switch: '' }}
                  role="switch"
                  aria-checked={onBudget}
                  checked={onBudget}
                  onChange={(e) => setOnBudget(e.currentTarget.checked)}
                />
              </label>
            </Section>
            {name.trim() && nameProblem && <p className="ios-section-footer">{nameProblem}</p>}
            {saveProblem && (
              <p className="entry-save-error" role="alert">
                {saveProblem}
              </p>
            )}
            <Section title="Note">
              <textarea
                className="ios-row ios-field"
                value={note}
                placeholder="Note"
                aria-label="Note"
                rows={3}
                onInput={(e) => setNote(e.currentTarget.value)}
              />
            </Section>
            <Section>
              <button type="button" className="ios-row tinted" onClick={() => save({ hidden: !account.hidden })}>
                {account.hidden ? 'Show Account' : 'Hide Account'}
              </button>
            </Section>
            <p className="ios-section-footer">
              {account.hidden
                ? 'Shown again, it is back in the sidebar and as a transfer payee.'
                : 'A hidden account keeps its transactions; it leaves the list of accounts and of transfer payees.'}
            </p>
            <Section>
              <button
                type="button"
                className="ios-row destructive"
                disabled={!account.deletable}
                onClick={() => setDeleting(true)}
              >
                Delete Account
              </button>
            </Section>
            {!account.deletable && (
              <p className="ios-section-footer">
                Only an account with no transactions, entered or scheduled, can be deleted. Hide it instead to keep its
                history.
              </p>
            )}
          </div>
        </ios-page>
        {picking && (
          <TypePage
            type={type}
            onPick={(t) => {
              setType(t);
              nav.current?.pop();
            }}
          />
        )}
      </ios-nav-stack>
      <ActionSheet
        open={deleting}
        title={`Delete account “${account.name}”? Deleting an account cannot be undone.`}
        action="Delete Account"
        onAction={() => {
          setDeleting(false);
          done({ deleteAccount: account.id });
        }}
        onCancel={() => setDeleting(false)}
      />
    </ios-sheet>
  );
}
