// Add Account, as desktop's (CreateAccountDialog): a name, a type, whether it is budgeted, and today's balance. A
// liability's balance is what is owed, entered as a plain number; the type is chosen on a page pushed over the form.
import { useEffect, useRef, useState } from 'react';
import {
  ACCOUNT_TYPES,
  type AccountType,
  type Currency,
  dayAt,
  MONEY_WORDS,
  type Rules,
} from '../../../engine/budget/model';
import { accountNameProblem, type Change, TYPE_NAMES } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import { addAccountChange } from '../../../engine/edit';
import {
  Check,
  ConfirmButton,
  type IosNavStack,
  type IosSheet,
  Section,
  useElementEvent,
  CloseButton,
} from '../../kit';
import { failureWords } from '../../../engine/words/problem';

export { accountNameProblem, startingBalance, TYPE_NAMES } from '../../../engine/budget/changes';

export function AddAccountSheet({
  currency,
  taken,
  onAdd,
  onClose,
  rules,
}: {
  currency: Currency;
  taken: readonly string[];
  onAdd: (change: Change) => Saved | undefined;
  onClose: () => void;
  rules?: Rules;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('Checking');
  const [onBudget, setOnBudget] = useState(true);
  const [text, setText] = useState('');
  const [saveProblem, setSaveProblem] = useState('');
  const [picking, setPicking] = useState(false);
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  const field = useRef<HTMLInputElement>(null);
  useElementEvent(sheet, 'closed', onClose);
  useElementEvent(nav, 'pop', () => setPicking(false));
  useEffect(() => field.current?.focus(), []);
  const nameProblem = accountNameProblem(name, taken);
  const made = addAccountChange({ name, type, onBudget }, text, dayAt(new Date()), currency);
  const asset = ACCOUNT_TYPES[type].asset;
  const valid = !nameProblem && made !== null;
  const add = () => {
    if (!valid || made === null) return;
    const saved = onAdd(made);
    if (saved?.saved === false) {
      setSaveProblem(failureWords(saved.problem));
      return;
    }
    setSaveProblem('');
    sheet.current?.close();
  };
  return (
    <ios-sheet ref={sheet} label="Add Account">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ConfirmButton label="Add" disabled={!valid} onClick={add} />
        <ios-page heading="Add Account">
          <div className="ios-page-body">
            <Section>
              <input
                ref={field}
                className="ios-row ios-field"
                value={name}
                placeholder="Account Name"
                aria-label="Account Name"
                enterKeyHint="next"
                autoComplete="off"
                onInput={(e) => setName(e.currentTarget.value)}
              />
              <button type="button" className="ios-row" onClick={() => setPicking(true)}>
                <span className="ios-row-label grow">Type</span>
                <span className="ios-row-value">{TYPE_NAMES[type]}</span>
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
            <Section title={asset ? 'Balance today' : 'Owed today'}>
              <input
                className="ios-row ios-field"
                inputMode="decimal"
                value={text}
                placeholder={currency.plain(0)}
                aria-label={asset ? 'Balance today' : 'Owed today'}
                enterKeyHint="done"
                onInput={(e) => setText(e.currentTarget.value)}
              />
            </Section>
            {saveProblem && (
              <p className="entry-save-error" role="alert">
                {saveProblem}
              </p>
            )}
            <p className="ios-section-footer">
              {name.trim() && nameProblem
                ? nameProblem
                : onBudget
                  ? `Budget accounts hold money you budget: their balance counts in ${MONEY_WORDS[rules ?? 'ynab4'].toBudget}.`
                  : 'Off-budget accounts track what you own or owe without budgeting it, like a house or a loan.'}
            </p>
          </div>
        </ios-page>
        {picking && (
          <TypePage
            type={type}
            onPick={(t) => {
              setType(t);
              // Desktop suggests budgeting the everyday accounts and not the long-term ones.
              setOnBudget(ACCOUNT_TYPES[t].onBudget);
              nav.current?.pop();
            }}
          />
        )}
      </ios-nav-stack>
    </ios-sheet>
  );
}

/** The account types, on a page pushed over a form; `onPick` pops it. */
export function TypePage({ type, onPick }: { type: AccountType; onPick: (type: AccountType) => void }) {
  return (
    <ios-page heading="Type">
      <div className="ios-page-body">
        <Section>
          {(Object.keys(TYPE_NAMES) as AccountType[]).map((t) => (
            <button type="button" key={t} className="ios-row" onClick={() => onPick(t)}>
              <span className="ios-row-label grow">{TYPE_NAMES[t]}</span>
              {t === type && <Check />}
            </button>
          ))}
        </Section>
      </div>
    </ios-page>
  );
}
