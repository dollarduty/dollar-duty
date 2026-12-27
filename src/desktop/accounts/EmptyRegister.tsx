// An empty register says why it is empty, and the way on.
import { useState } from 'react';
import type { Account } from '../../engine/budget/model';
import { sameTerm, UNCLEARED } from '../../engine/budget/view';
import { useView } from '../data/context';
import { NEEDS_CATEGORY, TO_APPROVE } from '../model/attention';
import { Button, Icon } from '../kit';
import { AddAccount } from './AccountDialogs';
import type { RegisterFilter } from './use-register-filter';

export function EmptyRegister({
  name,
  account,
  filter,
  searched,
  hiding,
  onShowReconciled,
}: {
  name: string;
  account: Account | null | undefined;
  filter: RegisterFilter;
  searched: boolean;
  hiding: boolean;
  onShowReconciled: () => void;
}) {
  const view = useView();
  const all = !account;
  const { months, only, applied } = filter;
  const [addingAccount, setAddingAccount] = useState(false);
  return (
    <>
      <div className="dd-empty">
        {searched && !months && only && [TO_APPROVE, NEEDS_CATEGORY, UNCLEARED].some((t) => sameTerm(only, t)) ? (
          // Found with a count's button and nothing left: good news, said so, as the budget says nothing is overspent.
          <div data-tone="good" className="dd-empty" style={{ padding: 0 }}>
            <Icon name="check-circle" size={22} className="dd-empty-icon" />
            <p>
              {sameTerm(only, TO_APPROVE)
                ? 'Nothing to approve'
                : sameTerm(only, UNCLEARED)
                  ? 'Everything has cleared'
                  : 'Every transaction has a category'}
            </p>
            <p className="why">
              {sameTerm(only, TO_APPROVE)
                ? `Every transaction the scheduler or an import entered in ${all ? 'every account' : name} has been approved or rejected.`
                : sameTerm(only, UNCLEARED)
                  ? `Nothing in ${all ? 'any account' : name} is waiting to clear: the cleared balance is the working balance.`
                  : `Nothing in ${all ? 'any account' : name} is waiting for a category.`}
            </p>
            <Button onPress={() => filter.setQuery('')}>Show every transaction</Button>
          </div>
        ) : searched ? (
          <>
            <p>No transactions match.</p>
            <p className="why">
              {applied.trim()
                ? `Nothing in ${all ? 'any account' : name} matches these filters`
                : `Nothing in ${all ? 'any account' : name} falls in the dates chosen`}
              {applied.trim() && months ? ', in the dates chosen' : ''}.
            </p>
            <Button onPress={filter.clear}>Clear all filters</Button>
          </>
        ) : all && view.accounts.length === 0 ? (
          <>
            <p>Add an account first</p>
            <p className="why">Transactions are kept in accounts.</p>
            <Button onPress={() => setAddingAccount(true)}>Add account</Button>
          </>
        ) : hiding ? (
          <>
            <p>No unreconciled transactions.</p>
            <p className="why">
              Every transaction in {all ? 'every account' : name} is reconciled, and reconciled transactions are hidden.
            </p>
            <Button onPress={onShowReconciled}>Show reconciled transactions</Button>
          </>
        ) : (
          <>
            <p>No transactions yet.</p>
            <p className="why">
              {account?.hidden
                ? 'This account is closed, so it takes no new transactions. Reopen it from the account menu to add some.'
                : all
                  ? 'No account in this budget has a transaction yet. Add Transaction starts the first one.'
                  : `${name} has no transactions yet. Add Transaction starts the first one.`}
            </p>
          </>
        )}
      </div>
      {addingAccount && <AddAccount onClose={() => setAddingAccount(false)} />}
    </>
  );
}
