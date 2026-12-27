// The Accounts tab: a navigation stack, like Settings or Mail. The first page lists the accounts
// grouped with their balances under the total, as Budget lists its categories; tapping one pushes its register, which swipes back.
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useHideAmounts } from '../../context/hide-amounts';
import {
  BarActions,
  byMonth,
  hideAmountsItem,
  MorePages,
  monthHeading,
  type IosNavStack,
  type MenuItem,
  menuIcon,
  SearchBox,
  settingsItem,
  rowDay,
  SummaryPill,
  tap,
  useElementEvent,
  useHoldMenu,
  useKeptScroll,
  usePages,
  useReorder,
} from '../../kit';
import {
  type Account,
  balanceKind,
  type BudgetData,
  type Currency,
  type Scheduled,
  type Transaction,
} from '../../../engine/budget/model';
import { type CardPayment, cardPayment, isLoanAccount, LOAN_WORDS } from '../../../engine/budget/plan';
import type { BudgetView, Saved, OpenBudget } from '../../../engine/budget/session';
import type { Change } from '../../../engine/budget/changes';
import {
  chipWords,
  CLEARED,
  hasTerm,
  joinTerms,
  RECONCILED,
  splitTerms,
  toggleTerm,
  UNCLEARED,
} from '../../../engine/budget/view';
import { CappedMoney, Collapse, FLAG_COLORS, LockGlyph, PendingRows } from '../../kit';
import { AddTransaction, TransactionSheet } from '../../sheets/entry/add-transaction';
import { ScheduledSection } from '../../sheets/entry/scheduled-section';
import {
  DatesButton,
  RegisterDatesSheet,
  SearchSuggestions,
  SearchSummary,
  type Searcher,
  useRegisterDates,
  useRegisterSearch,
  useSearchSuggestions,
} from '../../sheets/entry/register-search';
import { useDevice, useOpenBudget, useUiMemory } from '../../context';
import { BANK_WORDS, type FileAccount, importFromBank, readFiles } from '../../../engine/edit';
import { ImportSheet } from './import-sheet';
import { AddAccountSheet } from '../../sheets/entry/add-account-sheet';
import { EditAccountSheet } from './edit-account-sheet';
import { AdjustBalanceSheet, ReconcileSheet } from './reconcile-sheet';
import { LoanSheet } from './loan-sheet';
import { lastSeenAccounts, lastSeenStore } from '../../context/last-seen';
import { transactionMenu } from '../../sheets/entry/transaction-menu';
import { memoParts } from '../../../engine/words/memo-links';
import { OpenProblemCard } from '../../sheets/entry/open-problem';
import { SyncStatus } from '../../sheets/entry/sync-status';

const CREDIT = new Set(['CreditCard', 'LineofCredit']);
/** The icons of an account's actions, in its bar's menu and in the menu a hold on its row opens. */
const icons = {
  add: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v8M8 12h8'),
  reconcile: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12.5l2.7 2.7L16 9.5'),
  adjust: menuIcon('M12 4v8M8 8h8M8 18h8'),
  edit: menuIcon('M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4'),
  loan: menuIcon('M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01'),
};
/** The kept list's totals: none is shown (its amounts are hidden), so none is kept. */
const NO_TOTALS: BudgetData['accountTotals'] = { onBudget: 0, offBudget: 0, all: 0, hidden: 0 };

/**
 * The whole tab: the list of accounts, a register pushed over it, the "+ Transaction" button (which starts in the
 * open register's account) and the sheet that edits a transaction of the register. When `reselect` goes up, the
 * tab was tapped again, and the register goes back to the list.
 */
export function AccountsTab({
  view,
  reselect,
  olderRows,
  search,
  onChange,
  onSettings,
  installItem,
}: {
  view: Pick<
    BudgetView,
    | 'accounts'
    | 'hiddenAccounts'
    | 'accountTotals'
    | 'currency'
    | 'loaded'
    | 'path'
    | 'today'
    | 'scheduled'
    | 'status'
    | 'waiting'
    | 'notSent'
    | 'loans'
    | 'months'
    | 'rules'
  >;
  /** Reads a register's older transactions, a page at a time. */
  olderRows: OpenBudget['olderRows'];
  /** Desktop's search over a register's transactions, its drop-down and its Dates. */
  search: Searcher;
  reselect: number;
  /** A transaction cleared, uncleared or deleted, or an account added. */
  onChange: (change: Change) => Saved | undefined;
  onSettings: () => void;
  /** The Install App row of the bar's "…" menu, when this phone can install the app. */
  installItem?: MenuItem;
}) {
  const nav = useRef<IosNavStack>(null);
  const memory = useUiMemory();
  const { settings } = useDevice();
  // Until the budget is read, the list this phone showed last, with a bar for each balance (last-seen.ts).
  const seenStore = useMemo(() => lastSeenStore(settings), [settings]);
  const kept = useMemo(() => (view.loaded ? null : seenStore.accounts(view.path)), [seenStore, view.loaded, view.path]);
  useEffect(() => {
    if (!view.loaded) return;
    const t = window.setTimeout(() => seenStore.keepAccounts(view.path, view.currency, lastSeenAccounts(view)), 500);
    return () => clearTimeout(t);
  }, [view, seenStore]);
  const [openId, setOpenId] = useState(memory.openAccount.get(view.path) ?? null);
  const [editing, setEditing] = useState<Transaction | Scheduled | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [balancing, setBalancing] = useState<{ kind: 'reconcile' | 'adjust' | 'loan'; account: Account } | null>(null);
  /** An account's Loan item, for a loan account only (engine/budget/plan/loans.ts). */
  const loanItem = (account: Account): MenuItem[] =>
    isLoanAccount(account, view.loans)
      ? [{ label: LOAN_WORDS.title, icon: icons.loan, onSelect: () => setBalancing({ kind: 'loan', account }) }]
      : [];
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const [paying, setPaying] = useState<CardPayment | null>(null);
  /** A card's Record Payment item (engine/budget/plan/card-payment.ts). */
  const paymentItem = (account: Account): MenuItem[] => {
    const payment = cardPayment(view, account.id);
    return payment
      ? [
          {
            label: 'Record Payment',
            icon: menuIcon('M3 5.5h18v13H3zM3 10h18M7 15h4'),
            onSelect: () => setPaying(payment),
          },
        ]
      : [];
  };
  const budget = useOpenBudget();
  const picker = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState<{ files: FileAccount[]; problems: string[] } | null>(null);
  const [pulling, setPulling] = useState(false);
  const { accounts, currency } = view;
  const hideAmounts = useHideAmounts();
  const taken = [...accounts, ...view.hiddenAccounts].map((a) => a.name);
  const open = [...accounts, ...view.hiddenAccounts].find((a) => a.id === openId);
  const show = (id: string | null) => {
    // An account opened from the list starts at its newest rows; only a return from another tab finds it where it was.
    if (id) memory.scrollPlace.delete(`${view.path}|account:${id}`);
    memory.openAccount.set(view.path, id);
    setOpenId(id);
  };
  useElementEvent(nav, 'pop', () => show(null));
  const haptic = () => {
    if (settings.prefs.get().haptics) tap();
  };
  // A hold on an account in the list: the actions of its register's bar menu that need no register open, and a new
  // transaction in it. A hidden account has none: its register's bar menu edits it.
  const menuFor = (account: Account): MenuItem[][] => [
    [
      { label: 'Add Transaction', icon: icons.add, onSelect: () => setAddingTo(account.id) },
      ...paymentItem(account),
      {
        label: 'Reconcile Account',
        icon: icons.reconcile,
        onSelect: () => setBalancing({ kind: 'reconcile', account }),
      },
      { label: 'Adjust Balance', icon: icons.adjust, onSelect: () => setBalancing({ kind: 'adjust', account }) },
      ...loanItem(account),
    ],
    [{ label: 'Edit Account', icon: icons.edit, onSelect: () => setEditingAccount(account) }],
  ];
  // Back from another tab, the list and the open account are where they were left.
  const listPage = useRef<HTMLElement>(null);
  const registerPage = useRef<HTMLElement>(null);
  useKeptScroll(listPage, memory.scrollPlace, view.loaded ? `${view.path}|accounts` : null);
  useKeptScroll(registerPage, memory.scrollPlace, view.loaded && open ? `${view.path}|account:${open.id}` : null);
  const seen = useRef(reselect);
  useEffect(() => {
    if (reselect === seen.current) return;
    seen.current = reselect;
    nav.current?.pop();
  }, [reselect]);
  if (!view.loaded)
    return (
      <ios-nav-stack className="tab-stack">
        <div slot="trailing">
          <BarActions groups={[...(installItem ? [[installItem]] : []), [settingsItem(onSettings)]]} />
        </div>
        <div slot="caption" className="nav-caption" role="status">
          <SyncStatus status={view.status} waiting={view.waiting} notSent={view.notSent} />
        </div>
        <ios-page heading="Accounts">
          {view.status.kind === 'error' ? (
            <div className="ios-page-body">
              <OpenProblemCard problem={view.status.problem} />
            </div>
          ) : kept ? (
            <>
              {/* The list this phone showed last, its amounts hidden; the bars are pending.css's. */}
              <div className="figures-pending" inert aria-hidden="true">
                <AccountsView
                  accounts={kept.accounts}
                  hiddenAccounts={kept.hiddenAccounts}
                  totals={NO_TOTALS}
                  currency={kept.currency}
                  hideAmounts
                  onOpen={() => {}}
                  onAdd={() => {}}
                  onMove={() => {}}
                />
              </div>
              <p className="pending-said" role="status">
                Loading your budget…
              </p>
            </>
          ) : (
            <div className="ios-page-body">
              <PendingRows count={4} />
            </div>
          )}
        </ios-page>
      </ios-nav-stack>
    );
  const addAccountItem: MenuItem = {
    label: 'Add Account',
    icon: menuIcon('M12 5v14M5 12h14'),
    onSelect: () => setAdding(true),
  };
  const rootMenu: MenuItem[][] = installItem
    ? [[addAccountItem], [installItem], [hideAmountsItem(hideAmounts), settingsItem(onSettings)]]
    : [[addAccountItem, hideAmountsItem(hideAmounts), settingsItem(onSettings)]];
  return (
    <>
      <ios-nav-stack ref={nav} className="tab-stack">
        <div slot="trailing">
          <BarActions groups={rootMenu} />
        </div>
        <div slot="caption" className="nav-caption" role="status">
          <SyncStatus status={view.status} waiting={view.waiting} notSent={view.notSent} />
        </div>
        {/* An account's own actions, used now and then, in its bar's menu as Activity's are, so its transactions start near
            the top of the screen rather than under a stack of buttons. */}
        {open && (
          <div slot="deep-trailing">
            <BarActions
              groups={[
                // A closed account takes no new transactions (reconciling, adjusting and importing add them): it is read, and
                // edited to reopen it.
                ...(open.hidden
                  ? [[{ label: 'Edit Account', icon: icons.edit, onSelect: () => setEditingAccount(open) }]]
                  : [
                      [
                        ...paymentItem(open),
                        {
                          label: 'Reconcile Account',
                          icon: icons.reconcile,
                          onSelect: () => setBalancing({ kind: 'reconcile', account: open }),
                        },
                        {
                          label: 'Adjust Balance',
                          icon: icons.adjust,
                          onSelect: () => setBalancing({ kind: 'adjust', account: open }),
                        },
                        ...loanItem(open),
                        { label: 'Edit Account', icon: icons.edit, onSelect: () => setEditingAccount(open) },
                      ],
                      [
                        {
                          label: 'Import Transactions',
                          detail: 'QIF, OFX, QFX or CSV',
                          icon: menuIcon('M12 4v11M7 10l5 5 5-5M5 20h14'),
                          onSelect: () => picker.current?.click(),
                        },
                        {
                          label: pulling ? BANK_WORDS.pulling : BANK_WORDS.pull,
                          icon: menuIcon('M3 10l9-6 9 6M5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 20h18'),
                          disabled: pulling,
                          // Import from Bank (docs/bank-import.md): the linked bank accounts pulled, then the same Import Transactions as a file's.
                          onSelect: async () => {
                            setPulling(true);
                            const got = await importFromBank(budget.path, currency, open.id);
                            setPulling(false);
                            setImporting(got);
                          },
                        },
                      ],
                    ]),
                ...(installItem ? [[installItem]] : []),
                [hideAmountsItem(hideAmounts), settingsItem(onSettings)],
              ]}
            />
          </div>
        )}
        <ios-page ref={listPage} heading="Accounts">
          <AccountsView
            accounts={accounts}
            hiddenAccounts={view.hiddenAccounts}
            totals={view.accountTotals}
            currency={currency}
            onOpen={show}
            onAdd={() => setAdding(true)}
            onMove={(id, before) => onChange({ moveAccount: id, before })}
            menuFor={menuFor}
            haptic={haptic}
          />
        </ios-page>
        {open && (
          <ios-page ref={registerPage} key={open.id} heading={open.name}>
            <AccountRegisterView
              account={open}
              view={view}
              olderRows={olderRows}
              search={search}
              currency={currency}
              // None for a closed account, as on the desktop (registerSchedules).
              scheduled={
                open.hidden
                  ? []
                  : view.scheduled.filter((s) => s.accountId === open.id || s.transferAccountId === open.id)
              }
              today={view.today}
              onOpenSchedule={setEditing}
              // A split with a transfer line can only be changed on the desktop; trying to edit one says so.
              onEditEntry={(entry) => setEditing(entry)}
              onToggleCleared={(entry) => onChange({ edit: entry.id, set: { cleared: !entry.cleared } })}
              onDelete={(entry) => onChange({ remove: entry.id })}
              menuFor={(entry) => transactionMenu(entry, view.today, onChange)}
              haptic={haptic}
            />
          </ios-page>
        )}
      </ios-nav-stack>
      <AddTransaction accountId={open?.hidden ? undefined : open?.id} />
      {editing && <TransactionSheet editing={editing} onClose={() => setEditing(null)} />}
      {addingTo && <TransactionSheet accountId={addingTo} onClose={() => setAddingTo(null)} />}
      {paying && <TransactionSheet payment={paying} onClose={() => setPaying(null)} />}
      {adding && (
        <AddAccountSheet
          currency={currency}
          taken={taken}
          onAdd={onChange}
          onClose={() => setAdding(false)}
          rules={view.rules}
        />
      )}
      {balancing?.kind === 'reconcile' && (
        <ReconcileSheet
          account={view.accounts.find((a) => a.id === balancing.account.id) ?? balancing.account}
          today={view.today}
          currency={currency}
          uncleared={() => budget.search(balancing.account.id, UNCLEARED).rows}
          onChange={onChange}
          onClose={() => setBalancing(null)}
        />
      )}
      {balancing?.kind === 'loan' && (
        <LoanSheet
          account={view.accounts.find((a) => a.id === balancing.account.id) ?? balancing.account}
          loans={view.loans}
          today={view.today}
          currency={currency}
          onSave={(id, t) => budget.setLoan(id, t)}
          onCharge={onChange}
          onClose={() => setBalancing(null)}
        />
      )}
      {balancing?.kind === 'adjust' && (
        <AdjustBalanceSheet
          account={balancing.account}
          today={view.today}
          currency={currency}
          onAdjust={onChange}
          onClose={() => setBalancing(null)}
        />
      )}
      {/* Desktop's Import: QIF, OFX, QFX and CSV files, several at once. */}
      <input
        ref={picker}
        type="file"
        accept=".qif,.ofx,.qfx,.csv"
        multiple
        hidden
        aria-label="Choose files to import"
        onChange={async (e) => {
          const chosen = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = '';
          if (!chosen.length) return;
          const files = await Promise.all(
            chosen.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
          );
          const read = readFiles(files, currency.digits);
          setImporting({ files: read.accounts, problems: read.problems });
        }}
      />
      {open && importing && (
        <ImportSheet
          files={importing.files}
          problems={importing.problems}
          accounts={accounts}
          accountId={open.id}
          currency={currency}
          budget={budget}
          onClose={() => setImporting(null)}
        />
      )}
      {editingAccount && (
        <EditAccountSheet
          account={editingAccount}
          taken={taken}
          onSave={onChange}
          onClose={() => setEditingAccount(null)}
        />
      )}
    </>
  );
}

export function AccountsView({
  accounts,
  hiddenAccounts,
  totals,
  currency,
  hideAmounts = false,
  onOpen,
  onAdd,
  onMove,
  menuFor,
  haptic,
}: {
  accounts: Account[];
  hiddenAccounts: Account[];
  totals: BudgetData['accountTotals'];
  currency: Currency;
  /** Bullets in place of every amount, as the Budget tab's Hide Amounts draws them. */
  hideAmounts?: boolean;
  onOpen: (accountId: string) => void;
  onAdd: () => void;
  /** An account dragged to just before `before`, or to the end. */
  onMove: (accountId: string, before: string | null) => void;
  /** An account's menu, opened by touch and hold (kit/hold-menu.tsx). */
  menuFor?: (account: Account) => MenuItem[][];
  haptic?: () => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const cash = (n: number) => (hideAmounts ? '•••••' : currency.format(n));
  const toggle = (name: string) => {
    const next = new Set(collapsed);
    if (!next.delete(name)) next.add(name);
    setCollapsed(next);
  };
  // Grouped like the desktop's sidebar: budget, off-budget, then hidden with its own total.
  const groups: { name: string; accounts: Account[]; sum: number }[] = [
    { name: 'Budget Accounts', accounts: accounts.filter((a) => a.onBudget), sum: totals.onBudget },
    { name: 'Off-Budget Accounts', accounts: accounts.filter((a) => !a.onBudget), sum: totals.offBudget },
  ].filter((g) => g.accounts.length);
  const total = totals.all;

  return (
    <div className="ios-page-body accounts">
      <SummaryPill amount={cash(total)} label="All Accounts" tone={balanceKind(currency, total)} />
      {groups.map((g) => {
        const closed = collapsed.has(g.name);
        const { sum } = g;
        return (
          <section key={g.name} className="ios-section">
            <button
              type="button"
              className="acct-group"
              data-press
              aria-expanded={!closed}
              onClick={() => toggle(g.name)}
            >
              <svg
                className={`rtl-mirror chevron ${closed ? 'closed' : ''}`}
                viewBox="0 0 24 24"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path
                  d="M6 9l6 6 6-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="acct-group-name">{g.name}</span>
              <span className={`acct-group-sum ${currency.sign(sum) < 0 ? 'neg' : ''}`}>
                <CappedMoney text={cash(sum)} />
              </span>
            </button>
            <Collapse open={!closed}>
              <AccountGroup
                accounts={g.accounts}
                currency={currency}
                money={cash}
                onOpen={onOpen}
                onMove={onMove}
                menuFor={menuFor}
                haptic={haptic}
              />
            </Collapse>
          </section>
        );
      })}
      {hiddenAccounts.length > 0 &&
        (() => {
          const closed = collapsed.has('Hidden Accounts');
          return (
            <section className="ios-section">
              <button
                type="button"
                className="acct-group"
                data-press
                aria-expanded={!closed}
                onClick={() => toggle('Hidden Accounts')}
              >
                <svg
                  className={`rtl-mirror chevron ${closed ? 'closed' : ''}`}
                  viewBox="0 0 24 24"
                  width="16"
                  height="16"
                  aria-hidden="true"
                >
                  <path
                    d="M6 9l6 6 6-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="acct-group-name">Closed</span>
                <span className={`acct-group-sum ${currency.sign(totals.hidden) < 0 ? 'neg' : ''}`}>
                  <CappedMoney text={cash(totals.hidden)} />
                </span>
              </button>
              <Collapse open={!closed}>
                <div className="ios-group with-account-icons">
                  {hiddenAccounts.map((account) => {
                    const b = account.balance;
                    return (
                      <button
                        type="button"
                        key={account.id}
                        className="ios-row acct"
                        onClick={() => onOpen(account.id)}
                      >
                        <AccountIcon type={account.type} />
                        <span className="ios-row-label grow">{account.name}</span>
                        <span className={`acct-balance ${balanceKind(currency, b)}`}>
                          <CappedMoney text={cash(b)} />
                        </span>
                        <Chevron />
                      </button>
                    );
                  })}
                </div>
              </Collapse>
            </section>
          );
        })()}
      <div className="ios-group">
        <button type="button" className="ios-row tinted" onClick={onAdd}>
          Add Account
        </button>
      </div>
    </div>
  );
}

/** A group's accounts; touch and hold one for its menu, and drag it from there to another place in the group. */
function AccountGroup({
  accounts,
  currency,
  money,
  onOpen,
  onMove,
  menuFor,
  haptic,
}: {
  accounts: Account[];
  currency: Currency;
  money: (n: number) => string;
  onOpen: (accountId: string) => void;
  onMove: (accountId: string, before: string | null) => void;
  menuFor?: (account: Account) => MenuItem[][];
  haptic?: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const { settings } = useDevice();
  useReorder(
    list,
    (from, to) => {
      const rest = accounts.filter((_, i) => i !== from);
      onMove(accounts[from].id, rest[to]?.id ?? null);
    },
    () => settings.prefs.get().haptics && tap(),
    undefined,
    Boolean(menuFor),
  );
  return (
    <div ref={list} className="ios-group with-account-icons">
      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          currency={currency}
          money={money}
          onOpen={onOpen}
          menu={menuFor?.(account) ?? null}
          haptic={haptic}
        />
      ))}
    </div>
  );
}

function AccountRow({
  account,
  currency,
  money,
  onOpen,
  menu,
  haptic,
}: {
  account: Account;
  currency: Currency;
  money: (n: number) => string;
  onOpen: (accountId: string) => void;
  menu: MenuItem[][] | null;
  haptic?: () => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const held = useHoldMenu(ref, menu, { label: account.name, haptic });
  const b = account.balance;
  // The menu is a sibling, not a child: a tap on its items mustn't bubble (through the portal) to the row's own tap.
  return (
    <>
      <button
        type="button"
        ref={ref}
        className="ios-row acct"
        aria-haspopup={menu ? 'dialog' : undefined}
        onClick={() => onOpen(account.id)}
      >
        <AccountIcon type={account.type} />
        <span className="ios-row-label grow">{account.name}</span>
        <span className={`acct-balance ${balanceKind(currency, b)}`}>
          <CappedMoney text={money(b)} />
        </span>
        <Chevron />
      </button>
      {held}
    </>
  );
}

/** Search results drawn at a time. */
const RESULTS_PAGE = 100;

export function AccountRegisterView({
  account,
  view,
  olderRows,
  search,
  currency,
  scheduled = [],
  today = '',
  onOpenSchedule,
  onEditEntry,
  onToggleCleared,
  onDelete,
  menuFor,
  haptic,
}: {
  account: Account;
  /** The view the account is from: older pages are read again when it changes. */
  view: object;
  olderRows: OpenBudget['olderRows'];
  search: Searcher;
  currency: Currency;
  /** The account's scheduled transactions, listed above its register, and what opens one. */
  scheduled?: Scheduled[];
  today?: string;
  onOpenSchedule?: (s: Scheduled) => void;
  onEditEntry: (entry: Transaction) => void;
  onToggleCleared: (entry: Transaction) => void;
  onDelete: (entry: Transaction) => void;
  /** A transaction's menu, opened by touch and hold (sheets/entry/transaction-menu.tsx). */
  menuFor?: (entry: Transaction) => MenuItem[][] | null;
  haptic?: () => void;
}) {
  const cash = (n: number) => currency.format(n);
  const { cleared, uncleared, balance, reconciled } = account;
  const older = usePages((count) => olderRows(account.id, null, count), account.id, view, account.more);
  const [query, setQuery] = useState('');
  const decimalComma = currency.decimal === ',';
  // The search is the register's one filter, as on the desktop (engine/budget/view/filter-terms.ts): the terms ended with a
  // comma are chips in plain words, the rest is what the field shows.
  const { terms, text: typed } = splitTerms(query, decimalComma);
  const words = (t: string) => {
    const w = chipWords(t);
    return w.kind ? `${w.kind} ${w.value}` : w.value;
  };
  const tools = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(RESULTS_PAGE);
  const dates = useRegisterDates(search, account.id, view, today, currency.dates);
  const [choosingDates, setChoosingDates] = useState(false);
  const suggest = useSearchSuggestions(search, account.id, typed, view);
  // A search runs over the whole register, not only the pages shown.
  const found = useRegisterSearch(search.search, account.id, query, view, dates.range);
  const entries = found ? found.rows.slice(0, limit) : [...account.transactions, ...older.rows];
  // By month, each row with its own date, as Google Pay and Wallet list them: a band a day halved what a screen showed.
  const months = byMonth(entries);
  const day = (iso: string) => rowDay(iso, today, currency.dates);
  return (
    <div className="ios-page-body register">
      <div className="register-balance">
        <div className={`total-amount ${currency.sign(balance) < 0 ? 'neg' : ''}`}>
          <CappedMoney text={cash(balance)} />
        </div>
        <div className="ios-caption">Working Balance</div>
        {/* Each figure is the filter for what it adds up, as on the desktop: Uncleared lists the uncleared transactions,
            whose total under the search is this figure; tapped again, every one. Reconciled is the part of Cleared already
            reconciled (Toolkit for YNAB's Show Reconciled Balance, reconcile-balance/index.ts). Drawn as the filter chips
            they are, under the balance, so the header stays short. */}
        <div className="balance-split">
          {(
            [
              ['Reconciled Balance', reconciled, RECONCILED, 'the reconciled transactions'],
              ['Cleared', cleared, CLEARED, 'the cleared and reconciled transactions'],
              ['Uncleared', uncleared, UNCLEARED, 'the uncleared transactions'],
            ] as const
          ).map(([caption, amount, term, what]) => {
            const on = hasTerm(query, term, decimalComma);
            return (
              <button
                key={caption}
                type="button"
                className={`spend-filter balance-filter ${on ? 'on' : ''}`}
                aria-pressed={on}
                aria-label={`${caption} ${cash(amount)}. ${on ? 'Show every transaction' : `Show only ${what}`}`}
                onClick={() => {
                  setQuery(toggleTerm(query, term, decimalComma));
                  setLimit(RESULTS_PAGE);
                  // Turned on: the list it filters comes into view, under the schedules.
                  if (!on)
                    requestAnimationFrame(() => tools.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                }}
              >
                <span className="ios-caption">{caption}</span>
                <CappedMoney text={cash(amount)} />
              </button>
            );
          })}
        </div>
      </div>
      {onOpenSchedule && (
        <ScheduledSection
          items={scheduled}
          currency={currency}
          money={cash}
          today={today}
          accountId={account.id}
          onOpen={onOpenSchedule}
        />
      )}

      <div className="spend-tools" ref={tools}>
        <SearchBox
          value={typed}
          label="Search this account"
          onInput={(q) => {
            setQuery(joinTerms(terms, q));
            setLimit(RESULTS_PAGE);
          }}
          onFocus={suggest.focus}
          onBlur={suggest.blur}
        />
        {(suggest.focused || query.trim() || dates.range) && (
          <DatesButton dates={dates} onOpen={() => setChoosingDates(true)} />
        )}
        {/* Each filter on, in the desktop's words, × to take it off. */}
        {terms.map((t) => (
          <button
            key={t}
            type="button"
            className="spend-filter on filter-chip"
            aria-label={`Remove the filter: ${words(t)}`}
            onClick={() =>
              setQuery(
                joinTerms(
                  terms.filter((x) => x !== t),
                  typed,
                ),
              )
            }
          >
            <bdi>{words(t)}</bdi>
            <span aria-hidden="true">×</span>
          </button>
        ))}
      </div>
      <SearchSuggestions
        suggestions={suggest.suggestions}
        onPick={(text) => setQuery(joinTerms(terms, suggest.pick(text)))}
      />
      {found && (
        <SearchSummary
          found={found}
          query={[...terms.map(words), typed.trim()].filter(Boolean).join(', ')}
          money={cash}
        />
      )}

      {months.map((m) => (
        <section key={m.month} className="ios-section month-section">
          <h3 className="ios-section-header day-header">{monthHeading(m.month, currency.dates)}</h3>
          <div className="ios-group">
            {m.items.map((t) => (
              <RegisterRow
                key={t.id}
                t={t}
                currency={currency}
                when={day(t.date)}
                detail={regDetail(t)}
                onEditEntry={onEditEntry}
                onToggleCleared={onToggleCleared}
                onDelete={onDelete}
                menu={menuFor?.(t) ?? null}
                haptic={haptic}
              />
            ))}
          </div>
        </section>
      ))}
      {!entries.length && (
        <div className="ios-empty">{found ? 'No transactions match.' : 'No transactions in this account yet.'}</div>
      )}
      {entries.length > 0 && (
        <MorePages
          more={found ? found.rows.length > limit : older.more}
          onMore={() => (found ? setLimit((n) => n + RESULTS_PAGE) : older.showMore())}
          shown={entries.length}
          end={found ? 'No more matches' : 'No older transactions'}
        />
      )}
      {choosingDates && (
        <RegisterDatesSheet dates={dates} dateLocale={currency.dates} onClose={() => setChoosingDates(false)} />
      )}
    </div>
  );
}

/** A memo's http(s) URLs as links, kept over the row's own tap so a link opens instead of the transaction (memo-links.ts). */
function MemoLinks({ memo }: { memo: string }) {
  const parts = memoParts(memo);
  if (!parts.some((p) => p.kind === 'link')) return <>{memo}</>;
  let at = 0;
  return (
    <>
      {parts.map((p) => {
        const key = at;
        at += p.text.length;
        return p.kind === 'link' ? (
          <a
            key={key}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            title={p.href}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={key}>{p.text}</Fragment>
        );
      })}
    </>
  );
}

/** A register row's second line: its category, or where it is in syncing, then a schedule's warning and the memo. */
export const regDetail = (t: Transaction) =>
  [
    t.state === 'waiting' ? 'Waiting to sync' : t.state === 'edited' ? 'Changed, waiting to sync' : t.category,
    t.twice && 'Entered twice from its schedule?',
    t.review && 'Needs review',
    t.memo,
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * A register's transaction: a tap edits it, its dot clears it, a swipe shows Clear and Delete, and touch and hold opens
 * its menu (kit/hold-menu.tsx), in the words of the desktop's menu for selected transactions.
 */
function RegisterRow({
  t,
  currency,
  when,
  detail,
  onEditEntry,
  onToggleCleared,
  onDelete,
  menu,
  haptic,
}: {
  t: Transaction;
  currency: Currency;
  when: string;
  detail: string;
  onEditEntry: (entry: Transaction) => void;
  onToggleCleared: (entry: Transaction) => void;
  onDelete: (entry: Transaction) => void;
  menu: MenuItem[][] | null;
  haptic?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cash = (n: number) => currency.format(n);
  const waiting = t.state === 'waiting';
  const held = useHoldMenu(ref, menu, { label: `${t.payee || 'No payee'}, ${cash(t.amount)}`, haptic });
  const lead = regDetail({ ...t, memo: null });
  const hasLink = Boolean(t.memo && memoParts(t.memo).some((p) => p.kind === 'link'));
  return (
    <>
      <SwipeRow
        disabled={waiting}
        actions={[
          // A reconciled transaction is locked: it is unlocked in its sheet, which warns first, as the desktop does.
          ...(t.reconciled
            ? []
            : [{ label: t.cleared ? 'Unclear' : 'Clear', kind: 'tint' as const, run: () => onToggleCleared(t) }]),
          { label: 'Delete', kind: 'destructive', run: () => onDelete(t) },
        ]}
      >
        <div
          ref={ref}
          aria-haspopup={menu ? 'dialog' : undefined}
          className={`ios-row reg-row ${t.state === 'waiting' ? 'waiting' : ''}`}
        >
          {t.reconciled ? (
            <span className="cleared-dot locked" role="img" aria-label="Reconciled">
              <LockGlyph />
            </span>
          ) : (
            <button
              type="button"
              className={`cleared-dot ${t.cleared ? 'on' : ''}`}
              aria-label={t.cleared ? 'Cleared. Tap to mark uncleared' : 'Uncleared. Tap to mark cleared'}
              disabled={t.state === 'waiting'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCleared(t);
              }}
            >
              C
            </button>
          )}
          {/* The row's tap: a button over the whole row, after the dot, as Tab and VoiceOver reach them, and not around it (UI-15), named by what the row shows, payee first. */}
          <button
            type="button"
            className="reg-open"
            aria-label={`${t.payee || 'No payee'}, ${when}, ${detail}, ${cash(t.amount)}`}
            disabled={t.state === 'waiting'}
            onClick={() => onEditEntry(t)}
          />
          <div className="tx-main" aria-hidden={hasLink ? undefined : true}>
            <div className="tx-payee">
              {t.flag && <span className="flag-dot" style={{ background: FLAG_COLORS[t.flag] }} />}
              {t.payee || 'No payee'}
            </div>
            <div className="tx-detail">
              {lead && (
                <>
                  {lead}
                  {t.memo ? ' · ' : ''}
                </>
              )}
              {t.memo && <MemoLinks memo={t.memo} />}
            </div>
          </div>
          <div className="spend-end" aria-hidden="true">
            <div className={`amount ${currency.sign(t.amount) > 0 ? 'inflow' : ''}`}>
              <CappedMoney text={cash(t.amount)} />
            </div>
            <div className="tx-detail">{when}</div>
          </div>
        </div>
      </SwipeRow>
      {held}
    </>
  );
}

type SwipeAction = { label: string; kind: 'tint' | 'destructive'; run: () => void };

/**
 * Swipe a row left to show its actions, like UITableView's trailing swipe actions. The row is a
 * small horizontal scroll-snap container, so it follows the finger natively and settles open or
 * shut; a swipe right on a closed row goes on to the page's swipe back. One row is open at a time.
 */
function SwipeRow({
  actions,
  disabled,
  children,
}: {
  actions: SwipeAction[];
  disabled?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const memory = useUiMemory();
  const close = () => ref.current?.scrollTo({ left: 0, behavior: 'smooth' });
  if (disabled) return <>{children}</>;
  return (
    <div
      ref={ref}
      className="swipe-row"
      onScroll={(e) => {
        const el = e.currentTarget;
        if (el.scrollLeft > 4 && memory.openRow !== el) {
          memory.openRow?.scrollTo({ left: 0, behavior: 'smooth' });
          memory.openRow = el;
        }
      }}
      onClickCapture={(e) => {
        // A tap on an open row's content closes it rather than opening the transaction.
        const el = ref.current;
        if (!el) return;
        if (el.scrollLeft > 4 && !(e.target as Element).closest('.swipe-actions')) {
          e.stopPropagation();
          close();
        }
      }}
    >
      {children}
      <div className="swipe-actions">
        {actions.map((a) => (
          <button
            type="button"
            key={a.label}
            className={`swipe-action ${a.kind}`}
            onClick={() => {
              close();
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Chevron() {
  return (
    <svg className="rtl-mirror ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
      <path
        d="M9 4.5l7.5 7.5L9 19.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AccountIcon({ type }: { type: string }) {
  const credit = CREDIT.has(type);
  return (
    <span className={`acct-icon ${credit ? 'credit' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
        {credit ? (
          <path d="M3 6h18v12H3zM3 9.5h18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        ) : (
          <>
            <rect x="2.5" y="6.5" width="19" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </>
        )}
      </svg>
    </span>
  );
}
