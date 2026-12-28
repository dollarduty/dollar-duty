// The Payee page of the transaction sheet, like the YNAB iPhone app's: one "Transfer Between Accounts" row
// at the top (the accounts are picked on the form afterwards), then the payees in lettered sections as in Contacts.
// While searching it shows the matching payees in one list, best match first (engine/words/find.ts), and offers to
// create the payee typed.
import { useMemo, useState } from 'react';
import type { Payee } from '../../../engine/budget/model';
import type { PickedPayee } from './entry-form';
import { Check, Icon, SearchField, Section } from '../../kit';
import { findAll, findScore } from '../../../engine/words/find';
import { groupByLetter } from './payee-sections';

const TRANSFER_LABEL = 'Transfer Between Accounts';

export function PayeePicker({
  payees,
  showTransfer,
  selected,
  onPick,
  onTransfer,
  whole,
}: {
  payees: Payee[];
  /** Whether the transaction may become a transfer: the same rule as the sheet's Spending/Inflow/Transfer menu. */
  showTransfer: boolean;
  selected: string | null;
  onPick: (p: PickedPayee) => void;
  onTransfer?: () => void;
  /** For a split's line: going by the transaction's payee, called `name`. */
  whole?: { name: string; selected: boolean; onPick: () => void };
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const sections = useMemo(
    () =>
      q
        ? [{ letter: '', items: findAll(payees, q, (p) => p.name) }].filter((s) => s.items.length)
        : groupByLetter(payees),
    [payees, q],
  );
  // The same name but for case, accents and punctuation is that payee, not a new one ("traderjoes", Trader Joe's).
  const exact = q ? payees.find((p) => findScore(p.name, q) === 0) : undefined;
  // While searching, only a query that starts one of its words ("tra", "between") keeps the Transfer row.
  const transferShown = showTransfer && (!q || (findScore(TRANSFER_LABEL, q) ?? 3) <= 2);
  const pickTyped = () => {
    if (!q) return;
    onPick(exact ? { id: exact.id, name: exact.name } : { id: null, name: query.trim() });
  };
  return (
    <div className="ios-page-body">
      <SearchField
        value={query}
        placeholder="Find or add a payee"
        onInput={setQuery}
        onEnter={pickTyped}
        focusOnMount
      />
      {q && !exact && (
        <Section>
          <button type="button" className="ios-row tinted" onClick={pickTyped}>
            <span className="plus" aria-hidden="true">
              +
            </span>
            <span className="ios-row-label grow">Create “{query.trim()}” Payee</span>
          </button>
        </Section>
      )}
      {whole && !q && (
        <Section>
          <button type="button" className="ios-row" onClick={whole.onPick}>
            <span className="ios-row-label">Same as Transaction</span>
            <span className="ios-row-value">
              <bdi>{whole.name}</bdi>
            </span>
            {whole.selected && <Check />}
          </button>
        </Section>
      )}
      {transferShown && (
        <Section title="Payments and Transfers">
          <button type="button" className="ios-row tinted" onClick={onTransfer}>
            <span className="ios-row-icon">
              <Icon name="transfer" />
            </span>
            <span className="ios-row-label grow">{TRANSFER_LABEL}</span>
          </button>
        </Section>
      )}
      {sections.map((s) => (
        <Section key={s.letter} title={s.letter || undefined}>
          {s.items.map((p) => (
            <button type="button" key={p.id} className="ios-row" onClick={() => onPick({ id: p.id, name: p.name })}>
              <span className="ios-row-label grow">{p.name}</span>
              {p.id === selected && <Check />}
            </button>
          ))}
        </Section>
      ))}
      {!q && !sections.length && !transferShown && (
        <div className="ios-empty">
          <strong>No Payees Yet</strong>
          <span>
            Payees can be a specific person or business, or something more general like “Paycheck”. Start typing to
            create a payee.
          </span>
        </div>
      )}
    </div>
  );
}
