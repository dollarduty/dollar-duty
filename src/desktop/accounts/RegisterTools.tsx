// The register's toolbar: Add Transaction, what acts on the ticked rows, the filters, what the register asks about, and the
// account's own actions.
import { type ReactNode, useMemo } from 'react';
import type { Account, Transaction } from '../../engine/budget/model';
import { cardPayment } from '../../engine/budget/plan';
import type { Change } from '../../engine/budget/changes';
import { joinTerms } from '../../engine/budget/view';
import type { Statement } from '../../engine/edit';
import { useOpenBudget, useView } from '../data/context';
import { attentionLabel, NEEDS_CATEGORY, TO_APPROVE } from '../model/attention';
import { SearchBox } from '../ui/SearchBox';
import { Button, Icon, Stack, Text } from '../kit';
import type { useRegisterColumns } from './columns';
import { FilterButton } from './FilterBar';
import { RegisterMenu } from './RegisterMenu';
import { SelectionMenu } from './SelectionMenu';
import { useImport } from './use-import';
import type { NewRowState } from './use-new-row';
import type { RegisterFilter } from './use-register-filter';
import type { RegisterRows } from './use-register-rows';

interface ToolsProps {
  accountId: string;
  account: Account | null | undefined;
  canAdd: boolean;
  filter: RegisterFilter;
  list: RegisterRows;
  chosen: Transaction[];
  onClearSelection: () => void;
  newRow: NewRowState;
  columns: ReturnType<typeof useRegisterColumns>;
  /** A loan's payoff beside the register; null where the account is no loan. */
  loan: { shown: boolean; toggle: () => void } | null;
  /** Why the last change was refused. */
  problem: string;
  keep: (change: Change) => boolean;
  onReconcile: (statement: Statement) => void;
  keepReconcile: (change: Change | null) => void;
}

export function RegisterTools({
  accountId,
  account,
  canAdd,
  filter,
  list,
  chosen,
  onClearSelection,
  newRow,
  columns,
  loan,
  problem,
  keep,
  onReconcile,
  keepReconcile,
}: ToolsProps) {
  const view = useView();
  const importing = useImport(account);
  const [settings, setSettings] = columns;
  const { terms, typed } = filter;
  const isCard = !!account && cardPayment(view, account.id) !== null;
  return (
    <div className="dd-reg-tools">
      {canAdd && (
        <Button variant="primary" onPress={newRow.start} isDisabled={newRow.adding} style={{ marginRight: 6 }}>
          <Icon name="add" size={10} style={{ marginRight: 4 }} /> Add Transaction
        </Button>
      )}
      {chosen.length > 0 && (
        <SelectionMenu chosen={chosen} accountId={accountId} keep={keep} onClear={onClearSelection} />
      )}
      <FilterButton
        accountId={accountId}
        range={filter.months}
        onRange={filter.setMonths}
        onTerm={filter.toggle}
        isOn={filter.isOn}
        onStart={(t) => filter.typeIn(t)}
        dateOpen={filter.dateOpen}
        onDateOpen={filter.setDateOpen}
      />
      {list.hiding && (
        <Chip clear="Show reconciled transactions" onClear={() => setSettings({ ...settings, reconciled: true })}>
          Reconciled hidden
        </Chip>
      )}
      <Asks accountId={accountId} filter={filter} />
      {problem && <Text style={{ color: 'var(--d-neg-fg)', marginLeft: 10 }}>{problem}</Text>}
      <Stack style={{ flex: 1 }} />
      {loan && (
        <Button variant="bare" className="dd-tool" aria-pressed={loan.shown} onPress={loan.toggle}>
          <Icon name="calculator" size={16} /> Loan
        </Button>
      )}
      {account && isCard && (
        <Button variant="bare" className="dd-tool" isDisabled={newRow.adding} onPress={newRow.startPayment}>
          <Icon name="card" size={16} /> Record payment
        </Button>
      )}
      <RegisterMenu
        account={account}
        columns={columns}
        searching={Boolean(list.searched)}
        importing={importing}
        keep={keep}
        onReconcile={onReconcile}
        keepReconcile={keepReconcile}
      />
      {importing.parts}
      {/* The field holds what is being typed; a term ended with a comma, or picked from its drop-down, becomes a chip. */}
      <SearchBox
        register={accountId}
        query={typed}
        onQuery={(t) => filter.setQuery(joinTerms(terms, t))}
        onBackspaceEmpty={terms.length ? () => filter.setQuery(joinTerms(terms.slice(0, -1))) : undefined}
        placeholder={terms.length || filter.months ? 'Search these' : 'Search'}
      />
    </div>
  );
}

/** Each a count on the button that lists them; pressed again, the search is cleared. */
function Asks({ accountId, filter }: { accountId: string; filter: RegisterFilter }) {
  const view = useView();
  const open = useOpenBudget();
  // What the register asks about, counted on the buttons that find it (desktop's own search terms), over the whole register.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, read again
  const asks = useMemo(
    () => ({
      approve: open.search(accountId, TO_APPROVE).rows.length,
      category: open.search(accountId, NEEDS_CATEGORY).rows.length,
    }),
    [open, view, accountId],
  );
  return (
    <>
      {(
        [
          ['approve', TO_APPROVE, asks.approve],
          ['category', NEEDS_CATEGORY, asks.category],
        ] as const
      ).map(([kind, term, n]) =>
        n > 0 || filter.isOn(term) ? (
          <Button
            key={kind}
            variant="bare"
            className="k-chip dd-ask"
            data-on={filter.isOn(term) || undefined}
            aria-pressed={filter.isOn(term)}
            title={
              filter.isOn(term)
                ? 'Take this filter off'
                : `Find ${kind === 'approve' ? 'the transactions to approve' : 'the transactions that need a category'}`
            }
            onPress={() => filter.toggle(term)}
          >
            <span className="k-chip-count" data-tone={kind === 'category' ? 'negative' : undefined}>
              <bdi>{n}</bdi>
            </span>
            {attentionLabel(kind, n).replace(/^\d+ /, '')}
          </Button>
        ) : null,
      )}
    </>
  );
}

/** A chip for what the register hides, drawn as the filter chips are (FilterBar.tsx): × shows it again. */
function Chip({ children, clear, onClear }: { children: ReactNode; clear: string; onClear: () => void }) {
  return (
    <span className="dd-filter-chip quiet">
      <span className="dd-filter-chip-body">{children}</span>
      <button type="button" className="dd-filter-chip-x k-layer" aria-label={clear} title={clear} onClick={onClear}>
        <Icon name="close" size={8} />
      </button>
    </span>
  );
}
