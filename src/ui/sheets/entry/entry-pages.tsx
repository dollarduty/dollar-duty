// The pages the entry sheet pushes: who, which category, which account, the split and its lines.
import { canBeTransfer, ownPayee, type Page, type PickedPayee } from './entry-form';
import { clearsOnEntry } from '../../../engine/edit';
import { CategoryList, ListPicker } from '../pickers/category-picker';
import { type FlagNaming, FlagNamesPage } from './flag-names-page';
import { PayeePicker } from './payee-picker';
import { SplitPage } from './split-page';
import type { Entry } from './use-entry';

type Account = Entry['lists']['accounts'][number];

/** Accounts to pick from, the budget's own apart from the ones only tracked. */
const accountSections = (accounts: Account[], selected: string | null) =>
  [
    { title: 'Budget Accounts', onBudget: true },
    { title: 'Tracking Accounts', onBudget: false },
  ].map(({ title, onBudget }) => ({
    title,
    items: accounts
      .filter((a) => a.onBudget === onBudget)
      .map((a) => ({ id: a.id, label: a.name, selected: a.id === selected })),
  }));

/** A page's heading and what it holds. The page itself is one element for as long as it is on show: the stack slides that element away. */
export function EntryPage({ entry, page, flags }: { entry: Entry; page: Page; flags?: FlagNaming }) {
  const { kind } = entry.form;
  const accountHeading = kind !== 'transfer' ? 'Account' : page === 'to' ? 'To' : 'From';
  const heading = {
    payee: 'Payee',
    split: 'Split',
    linePayee: 'Payee',
    lineTo: 'Transfer To',
    lineCategory: 'Category',
    category: 'Category',
    move: 'Move to Account',
    flags: 'Edit Flags',
    to: accountHeading,
    account: accountHeading,
  }[page];
  return (
    <ios-page data-page={page} heading={heading}>
      <PageContent entry={entry} page={page} flags={flags} />
    </ios-page>
  );
}

function PageContent({ entry, page, flags }: { entry: Entry; page: Page; flags?: FlagNaming }) {
  switch (page) {
    case 'payee':
      return <PayeeChoice entry={entry} />;
    case 'split':
      return <SplitLines entry={entry} />;
    case 'linePayee':
      return <LinePayeeChoice entry={entry} />;
    case 'lineTo':
      return <LineToChoice entry={entry} />;
    case 'lineCategory':
      return <LineCategoryChoice entry={entry} />;
    case 'category':
      return <CategoryChoice entry={entry} />;
    case 'flags':
      return flags ? <FlagNamesPage flags={flags} back={entry.back} /> : null;
    case 'move':
      return <MoveChoice entry={entry} />;
    default:
      return <AccountChoice entry={entry} page={page} />;
  }
}

function PayeeChoice({ entry }: { entry: Entry }) {
  const { lists, original, autofill, dispatch, back } = entry;
  const { kind, payee } = entry.form;
  const pickPayee = (p: PickedPayee) => {
    dispatch({ type: 'pickPayee', payee: p, lists, autofill, fresh: !original });
    back();
  };
  return (
    <PayeePicker
      payees={lists.payees}
      // Income comes from a payee. An existing transaction cannot become a transfer, as in the Kind menu.
      showTransfer={canBeTransfer(original) && kind !== 'in'}
      selected={payee?.id ?? null}
      onPick={pickPayee}
      onTransfer={() => {
        dispatch({ type: 'kind', kind: 'transfer' });
        back();
      }}
    />
  );
}

function SplitLines({ entry }: { entry: Entry }) {
  const { lists, derived, dispatch, back } = entry;
  const { kind, accountId, lines } = entry.form;
  const { split } = derived;
  // Gone while the page slides away after Don’t Split.
  if (!lines || !split) return null;
  return (
    <SplitPage
      lines={lines}
      payees={lines.map((l) => ownPayee(l, lists)?.name ?? '')}
      payee={entry.form.payee?.name ?? ''}
      amounts={split.amounts}
      remaining={split.remaining}
      total={kind === 'in' ? derived.amount : -derived.amount}
      categories={lists.categories}
      accounts={lists.accounts}
      accountId={accountId}
      currency={lists.currency}
      dispatch={dispatch}
      onUnsplit={() => {
        dispatch({ type: 'unsplit' });
        back();
      }}
    />
  );
}

function LinePayeeChoice({ entry }: { entry: Entry }) {
  const { lists, dispatch, back } = entry;
  const { lines, lineIndex, payee } = entry.form;
  const line = lines?.[lineIndex];
  const own = line ? ownPayee(line, lists) : null;
  const pick = (p: PickedPayee | null) => {
    dispatch({ type: 'pickLinePayee', payee: p });
    back();
  };
  return (
    <PayeePicker
      payees={lists.payees}
      showTransfer={false}
      selected={own?.id ?? null}
      onPick={pick}
      whole={{ name: payee?.name ?? '', selected: !own, onPick: () => pick(null) }}
    />
  );
}

function LineToChoice({ entry }: { entry: Entry }) {
  const { lists, dispatch, back } = entry;
  const { accountId, lines, lineIndex } = entry.form;
  // Desktop's split line takes another account in its payee field: money goes there, or comes from there.
  const at = lines?.[lineIndex]?.transferTo ?? '';
  const choices = lists.accounts.filter((a) => a.id !== accountId);
  const home = lists.accounts.find((a) => a.id === accountId);
  return (
    <ListPicker
      sections={[
        { title: '', items: [{ id: '', label: 'None', selected: at === '' }] },
        ...accountSections(choices, at),
      ]}
      onPick={(id) => {
        const to = lists.accounts.find((a) => a.id === id);
        dispatch({
          type: 'pickLineTo',
          accountId: id,
          keepsCategory: !to || (home?.onBudget !== false && !to.onBudget),
        });
        back();
      }}
    />
  );
}

function LineCategoryChoice({ entry }: { entry: Entry }) {
  const { lists, balances, dispatch, back } = entry;
  const { lines, lineIndex } = entry.form;
  return (
    <CategoryList
      categories={lists.categories}
      currency={lists.currency}
      balances={balances}
      incomeFirst={lines?.[lineIndex]?.inflow ?? false}
      focusSearch
      selected={lines?.[lineIndex]?.categoryId}
      onPick={(c) => {
        dispatch({ type: 'pickLineCategory', categoryId: c.id, income: c.income });
        back();
      }}
    />
  );
}

function CategoryChoice({ entry }: { entry: Entry }) {
  const { lists, balances, dispatch, back } = entry;
  const { kind, categoryId } = entry.form;
  return (
    <CategoryList
      categories={lists.categories}
      currency={lists.currency}
      balances={balances}
      incomeFirst={kind === 'in'}
      focusSearch
      selected={categoryId}
      onSplit={kind === 'transfer' ? undefined : () => dispatch({ type: 'split' })}
      onPick={(c) => {
        dispatch({ type: 'pickCategory', categoryId: c.id, income: c.income });
        back();
      }}
    />
  );
}

function MoveChoice({ entry }: { entry: Entry }) {
  const { lists, original, schedule, keep, back, setMoveReconciled } = entry;
  if (!original) return null;
  // The open accounts but its own; nor, for a transfer, the account at its other end.
  const choices = lists.accounts.filter((a) => a.id !== original.accountId && a.id !== original.transferAccountId);
  return (
    <ListPicker
      sections={accountSections(choices, null)}
      onPick={(id) => {
        if (!schedule && original.reconciled) {
          setMoveReconciled({ to: id, saving: false });
          back();
        } else keep({ moveTo: id, ids: [original.id] });
      }}
    />
  );
}

function AccountChoice({ entry, page }: { entry: Entry; page: Page }) {
  const { lists, dispatch, back } = entry;
  const { accountId, toAccountId } = entry.form;
  const target = page === 'to';
  const selected = target ? toAccountId : accountId;
  const choices = lists.accounts.filter((a) => !target || a.id !== accountId);
  return (
    <ListPicker
      sections={accountSections(choices, selected)}
      onPick={(id) => {
        dispatch({
          type: 'pickAccount',
          accountId: id,
          target,
          clears: clearsOnEntry(lists.accounts.find((a) => a.id === id)),
        });
        back();
      }}
    />
  );
}
