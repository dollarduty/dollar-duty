// Adding and editing an account, as Actual's CreateLocalAccountModal and account menu lay them out, with desktop's
// fields (CreateAccountDialog, the account editor): name, type, budget or off budget, and the balance today for a new
// one (a liability's as owed); a note; closing (hiding) and reopening; deleting one with no transactions, which asks
// first and can't be undone. The rules and words are the phone's (engine/budget/changes/account-names.ts).
import { useRef, useState } from 'react';
import { ACCOUNT_TYPES, type Account, type AccountType, MONEY_WORDS } from '../../engine/budget/model';
import { accountNameProblem, TYPE_NAMES } from '../../engine/budget/changes';
import { addAccountChange } from '../../engine/edit';
import { useChange, useView } from '../data/context';
import { Button, Confirm, Dialog, MoneyField, Stack, Text, TextField } from '../kit';
import { failureWords } from '../../engine/words/problem';

const TYPES = Object.keys(ACCOUNT_TYPES) as AccountType[];

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Stack style={{ gap: 4, flex: 1 }}>
      <Text style={{ color: 'var(--d-text-2)', fontSize: 'var(--fs-small)' }}>{label}</Text>
      {children}
    </Stack>
  );
}

function TypeSelect({ type, onType }: { type: AccountType; onType: (t: AccountType) => void }) {
  return (
    <select aria-label="Type" value={type} onChange={(e) => onType(e.target.value as AccountType)} className="k-field">
      {TYPES.map((t) => (
        <option key={t} value={t}>
          {TYPE_NAMES[t]}
        </option>
      ))}
    </select>
  );
}

const taken = (accounts: Account[], except?: string) => accounts.filter((a) => a.id !== except).map((a) => a.name);

export function AddAccount({ onClose, onAdded }: { onClose: () => void; onAdded?: () => void }) {
  const view = useView();
  const change = useChange();
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('Checking');
  const [onBudget, setOnBudget] = useState(true);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const nameProblem = accountNameProblem(name, taken([...view.accounts, ...view.hiddenAccounts]));
  const made = addAccountChange({ name, type, onBudget }, text, view.today, view.currency);
  const asset = ACCOUNT_TYPES[type].asset;
  const valid = !nameProblem && made !== null;
  return (
    <Dialog title="Add Account" width={480} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid || made === null) return;
          const saved = change(made);
          if (!saved.saved) return setProblem(failureWords(saved.problem));
          onAdded?.();
          onClose();
        }}
      >
        <Stack style={{ gap: 12 }}>
          <Labeled label="Name">
            <TextField autoFocus aria-label="Name" value={name} onChange={setName} />
          </Labeled>
          <Stack style={{ flexDirection: 'row', gap: 15 }}>
            <Labeled label="Type">
              <TypeSelect
                type={type}
                onType={(t) => {
                  setType(t);
                  setOnBudget(ACCOUNT_TYPES[t].onBudget);
                }}
              />
            </Labeled>
            <Labeled label={asset ? 'Balance today' : 'Owed today'}>
              <MoneyField
                signed
                aria-label={asset ? 'Balance today' : 'Owed today'}
                currency={view.currency}
                value={text}
                placeholder={view.currency.plain(0)}
                onChange={setText}
              />
            </Labeled>
          </Stack>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={!onBudget} onChange={(e) => setOnBudget(!e.target.checked)} /> Off budget
          </label>
          <Text style={{ color: 'var(--d-muted)' }}>
            {name.trim() && nameProblem
              ? nameProblem
              : onBudget
                ? `Budget accounts hold money you budget: their balance counts in ${MONEY_WORDS[view.rules ?? 'ynab4'].toBudget}.`
                : 'Off-budget accounts track money outside the budget, such as investments or a mortgage.'}
          </Text>
          <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
            {problem && <Text style={{ color: 'var(--d-neg-fg)', marginRight: 'auto' }}>{problem}</Text>}
            <Button onPress={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" isDisabled={!valid}>
              Create
            </Button>
          </Stack>
        </Stack>
      </form>
    </Dialog>
  );
}

export function EditAccount({
  account,
  onClose,
  onDeleted,
}: {
  account: Account;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const view = useView();
  const change = useChange();
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type as AccountType);
  const [onBudget, setOnBudget] = useState(account.onBudget);
  const [note, setNote] = useState(account.note);
  const [deleting, setDeleting] = useState(false);
  const [problem, setProblem] = useState('');
  const deleteButton = useRef<HTMLButtonElement>(null);
  const nameProblem = accountNameProblem(name, taken([...view.accounts, ...view.hiddenAccounts], account.id));
  return (
    <Dialog title="Edit Account" width={480} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (nameProblem) return;
          const saved = change({ editAccount: account.id, set: { name: name.trim(), type, note, onBudget } });
          if (!saved.saved) return setProblem(failureWords(saved.problem));
          onClose();
        }}
      >
        <Stack style={{ gap: 12 }}>
          <Labeled label="Name">
            <TextField aria-label="Name" value={name} onChange={setName} />
          </Labeled>
          <Labeled label="Type">
            <TypeSelect type={type} onType={setType} />
          </Labeled>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={!onBudget} onChange={(e) => setOnBudget(!e.target.checked)} /> Off budget
          </label>
          <Labeled label="Note">
            <textarea
              aria-label="Note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="k-field"
              style={{ height: 'auto', padding: 8, resize: 'vertical' }}
            />
          </Labeled>
          {name.trim() && nameProblem && <Text style={{ color: 'var(--d-neg-fg)' }}>{nameProblem}</Text>}
          {problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{problem}</Text>}
          <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {account.deletable && (
              <Button
                ref={deleteButton}
                variant="bare"
                style={{ color: 'var(--d-neg-fg)' }}
                onPress={() => setDeleting(true)}
              >
                Delete account
              </Button>
            )}
            <Stack style={{ flex: 1 }} />
            <Button onPress={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" isDisabled={Boolean(nameProblem)}>
              Save
            </Button>
          </Stack>
        </Stack>
      </form>
      {deleting && (
        <Confirm
          triggerRef={deleteButton}
          message={`Delete account “${account.name}”? Deleting an account cannot be undone.`}
          okText="Delete"
          onConfirm={() => {
            setDeleting(false);
            const saved = change({ deleteAccount: account.id });
            if (saved.saved) onDeleted();
            else setProblem(failureWords(saved.problem));
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </Dialog>
  );
}
