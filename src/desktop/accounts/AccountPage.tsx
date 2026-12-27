// Actual's account page (accounts/Account.tsx, Header.tsx, transactions/TransactionsTable.tsx) over the engine's
// registers: the header with the balance, the toolbar (Add New, the selected rows' actions, search), and the transactions newest first.
// A cell is typed into in place (one field, one change: model/register.ts); Add New opens Actual's new-transaction row.
// An account's register, or with 'all' every open account's. Rows are read a page at a time (OpenBudget.olderRows), the next
// as the end comes near (ReadAhead), so the register scrolls as one list, as YNAB 4's does.
// Search and Filter (YNAB 4's date filter: a range of months) read every transaction (OpenBudget.search); a
// category's Activity on the budget opens here with both set.
import { type ComponentProps, type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import { isLoanAccount } from '../../engine/budget/plan';
import { reconcileChange, type Statement } from '../../engine/edit';
import { failureWords } from '../../engine/words/problem';
import { useChange, useDevice, useOpenBudget, useView } from '../data/context';
import { amountColumnWidth } from '../model/register';
import type { RegisterCommand } from '../model/register-keys';
import { clearsSelectionOnSave } from '../model/register-options';
import type { Months } from '../model/routes';
import { registerSchedules } from '../model/scheduled';
import { Stack, Text } from '../kit';
import { useFlip } from '../ui/flip';
import { useNarrowWindow } from '../ui/narrow';
import { ReadAhead } from '../ui/read-ahead';
import { arrowKeys } from './cells';
import { BalancesContext, ColumnsContext, drawn, useRegisterColumns } from './columns';
import { EmptyRegister } from './EmptyRegister';
import { type LoanChartType, LoanPanel } from './LoanPanel';
import { NewTransaction } from './NewTransaction';
import { ReconcilingMessage } from './Reconcile';
import { RegisterFilters } from './RegisterFilters';
import { RegisterHead } from './RegisterHead';
import { RegisterHeader } from './RegisterHeader';
import { registerKeys } from './register-keys';
import { table } from './register-table';
import { RegisterTools } from './RegisterTools';
import { useRegisterSort } from './saved-sort';
import { ScheduledRows, scheduledInOrder } from './ScheduledRows';
import { TransactionRow } from './TransactionRow';
import { useNewRow } from './use-new-row';
import { useRegisterFilter } from './use-register-filter';
import { useRegisterRows } from './use-register-rows';
import { useRegisterSelection } from './use-register-selection';

interface AccountPageProps {
  accountId: string | 'all';
  loanChart: LoanChartType;
  /** What a schedule's row opens (desktop/schedules, which itself uses the register's cells: the app hands it in). */
  scheduleEditor: ComponentProps<typeof ScheduledRows>['Editor'];
  search?: string;
  months?: Months;
  /** A transaction to open selected, as a report's row links to it. */
  txn?: string;
}

export function AccountPage({ accountId, search = '', months, txn, loanChart, scheduleEditor }: AccountPageProps) {
  // A narrow window drops Memo before Payee or Category lose room.
  const narrow = useNarrowWindow();
  const view = useView();
  const open = useOpenBudget();
  const change = useChange();
  const device = useDevice();
  const all = accountId === 'all';
  const account = all ? null : [...view.accounts, ...view.hiddenAccounts].find((a) => a.id === accountId);
  // A loan's payoff (LoanPanel.tsx), docked beside the register as the budget's inspector is. Offered on a loan's account type, or any account with loan details.
  const isLoan = !!account && isLoanAccount(account, view.loans);
  const [loanAsked, setLoanAsked] = useState(0);
  const filter = useRegisterFilter(accountId, search, months);
  const newRow = useNewRow(accountId);
  const [sort, setSort] = useRegisterSort(accountId);
  const columnChoice = useRegisterColumns(accountId);
  const [settings, setSettings] = columnChoice;
  const columns = useMemo(() => drawn(settings, all, narrow), [settings, all, narrow]);
  const list = useRegisterRows(accountId, account, filter, settings.reconciled, sort, txn);
  const { rows } = list;
  const selection = useRegisterSelection(rows, filter.filterKey, txn);
  const { chosen } = selection;
  const [problem, setProblem] = useState('');
  const [statement, setStatement] = useState<Statement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view is a changed budget, read again
  const running = useMemo(
    () => (columns.balance ? open.runningBalances(accountId) : {}),
    [open, view, accountId, columns.balance],
  );
  const schedules = registerSchedules(view, accountId, { filtering: Boolean(list.searched) });
  // Outflow and Inflow one width, as wide as the longest figure in either (a split's lines are never longer than its
  // whole), so the two never differ whatever their amounts, as the budget's figure columns (without this, 101px and 96px).
  const figures = useMemo(() => rows.map((r) => view.currency.format(Math.abs(r.amount))), [rows, view.currency]);
  const amountWidth = amountColumnWidth([
    ...figures,
    ...schedules.map((s) => view.currency.format(Math.abs(s.amount))),
  ]);
  // A row that changes place under the same sort and filter glides there (flip.ts), so an edited date is seen to go.
  const rowsBody = useRef<HTMLTableSectionElement>(null);
  useFlip(rowsBody, list.list);
  /** Keeps a change; a refusal says why in the toolbar. */
  const keep = (c: Change) => {
    const saved = change(c);
    setProblem(saved.saved ? '' : failureWords(saved.problem));
    if (clearsSelectionOnSave(saved.saved, device.settings.prefs.get().deselectOnSave)) selection.clear();
    return saved.saved;
  };
  /** Finish reconciling: the statement's change kept, then the bar closes. */
  const keepReconcile = (c: Change | null) => {
    if (c && keep(c)) setStatement(null);
  };

  // The register's keys (model/register-keys.ts): ⌘N a new transaction and ⌘A every row here; SelectionMenu answers
  // the ones for the selected rows.
  const onKey = useRef<(c: RegisterCommand) => boolean>(() => false);
  useEffect(() => registerKeys((c) => onKey.current(c)), []);
  // What a row asks of the page: the same functions on every redraw, doing what the latest one would, so a row whose
  // transaction and tick are as they were is not drawn again (TransactionRow).
  const acts = useRef<{
    keep: (c: Change) => boolean;
    toggle: (id: string, on: boolean, range?: boolean) => void;
    only: (id: string) => void;
  }>({ keep, toggle: () => {}, only: () => {} });
  const row = useMemo(
    () => ({
      keep: (c: Change) => acts.current.keep(c),
      toggle: (id: string, on: boolean, range: boolean) => acts.current.toggle(id, on, range),
      only: (id: string) => acts.current.only(id),
    }),
    [],
  );
  if (!all && !account) return <Text style={{ padding: 20 }}>This account is not in the budget.</Text>;

  const name = all ? 'All accounts' : (account?.name ?? '');
  const canAdd = all ? view.accounts.length > 0 : Boolean(account && !account.hidden);
  const ticked = rows.filter((r) => selection.selected.has(r.id));
  onKey.current = (c) => {
    if (c === 'new' && canAdd) {
      newRow.start();
      return true;
    }
    if (c === 'select-all' && rows.length) {
      selection.all();
      return true;
    }
    if (c === 'edit' && chosen.length === 1) {
      const cell = document.querySelector<HTMLElement>(`tr[data-split-of="${CSS.escape(chosen[0])}"] td[data-field]`);
      cell?.click();
      return Boolean(cell);
    }
    if (c === 'deselect' && chosen.length) {
      selection.clear();
      return true;
    }
    return false;
  };
  acts.current = { keep, toggle: selection.toggle, only: selection.only };

  return (
    <Stack style={{ flex: 1, minWidth: 0, flexDirection: 'row', overflow: 'hidden' }}>
      <Stack style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
        <RegisterHeader name={name} account={account} filter={filter} chosen={ticked} />
        {/* The toolbar and the transactions in one card on the page. */}
        <div className="dd-reg-card">
          <RegisterTools
            accountId={accountId}
            account={account}
            canAdd={canAdd}
            filter={filter}
            list={list}
            chosen={ticked}
            onClearSelection={selection.clear}
            newRow={newRow}
            columns={columnChoice}
            loan={isLoan ? { shown: loanAsked > 0, toggle: () => setLoanAsked((n) => (n > 0 ? 0 : n + 1)) } : null}
            problem={problem}
            keep={keep}
            onReconcile={setStatement}
            keepReconcile={keepReconcile}
          />
          <RegisterFilters filter={filter} searched={list.searched} />
          {account && statement && (
            <ReconcilingMessage
              account={account}
              statement={statement}
              onClear={(ids) => keep({ selection: ids, set: { cleared: true } })}
              onFinish={() => keepReconcile(reconcileChange(account.id, statement.date, statement.balance, false))}
              onAdjust={() => keepReconcile(reconcileChange(account.id, statement.date, statement.balance, true))}
              onExit={() => setStatement(null)}
            />
          )}
          {/* The scrollbar sits inside the card, whose edge is the page's: the title bar does not move for it. */}
          <Stack style={{ flex: 1, overflow: 'auto' }} data-scrollbar-in-padding="">
            {/* Room for the optional columns, over the table's least width (register.css): Payee and Category take about a
            third of any width added, so a column's width and half again keeps Memo the room it had. */}
            <table
              className={`${table} dd-register`}
              style={
                {
                  '--dd-reg-extra': `${((columns.check ? 130 : 0) + (columns.balance ? 150 : 0)) * 1.5}px`,
                } as CSSProperties
              }
            >
              <RegisterHead
                all={all}
                columns={columns}
                sort={sort}
                onSort={setSort}
                selection={selection}
                count={rows.length}
                amountWidth={amountWidth}
              />
              <ColumnsContext.Provider value={columns}>
                <BalancesContext.Provider value={running}>
                  <tbody
                    ref={rowsBody}
                    onKeyDown={(e) => !selection.extend(e) && arrowKeys(e)}
                    onKeyUp={(e) => {
                      if (e.key === 'Shift') selection.endRun();
                    }}
                  >
                    {newRow.adding && (
                      <NewTransaction
                        key={newRow.reopened?.entry ?? ''}
                        reopened={newRow.reopened ?? undefined}
                        payment={newRow.payment ?? undefined}
                        accountId={all ? view.newTransactionAccount : accountId}
                        all={all}
                        keep={keep}
                        onClose={newRow.close}
                      />
                    )}
                    <ScheduledRows items={scheduledInOrder(schedules, sort)} all={all} Editor={scheduleEditor} />
                    {list.drawnRows.map((t) => (
                      <TransactionRow
                        key={t.id}
                        t={t}
                        all={all}
                        keep={row.keep}
                        selected={selection.selected.has(t.id)}
                        onSelect={row.toggle}
                        onOnly={row.only}
                        left={list.searched?.left.has(t.id)}
                      />
                    ))}
                  </tbody>
                </BalancesContext.Provider>
              </ColumnsContext.Provider>
            </table>
            {rows.length === 0 && !newRow.adding && (
              <EmptyRegister
                name={name}
                account={account}
                filter={filter}
                searched={Boolean(list.searched)}
                hiding={list.hiding}
                onShowReconciled={() => setSettings({ ...settings, reconciled: true })}
              />
            )}
            <ReadAhead more={list.hasMore} onMore={list.readMore} shown={list.drawnRows.length}>
              {list.sorted ? 'Show more transactions' : 'Show older transactions'}
            </ReadAhead>
          </Stack>
        </div>
      </Stack>
      {account && isLoan && loanAsked > 0 && (
        <LoanPanel
          key={account.id}
          account={account}
          asked={loanAsked}
          onClose={() => setLoanAsked(0)}
          Chart={loanChart}
        />
      )}
    </Stack>
  );
}
