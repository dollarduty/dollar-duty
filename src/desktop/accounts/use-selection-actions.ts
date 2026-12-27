// What can be done to the selected transactions, and doing it.
import type { Change } from '../../engine/budget/changes';
import type { Transaction } from '../../engine/budget/model';
import { unmatchChange } from '../../engine/edit';
import { approvable, rejectable } from '../../engine/words/review';
import { useOpenBudget, useView } from '../data/context';
import { download } from '../ui/download';
import { Menu, type MenuItemData } from '../kit';
import { moveTargets } from '../model/move-targets';
import { clearedToggle, type RegisterCommand } from '../model/register-keys';

/** The menus' choices that ask something first, each in a popup of its own (SelectionPopups.tsx). */
export type Asks = 'memo' | 'rename' | 'account' | 'categorize' | 'flag' | 'delete' | 'reject';

export function useSelectionActions(
  chosen: Transaction[],
  accountId: string,
  keep: (c: Change) => boolean,
  onClear: () => void,
) {
  const view = useView();
  const open = useOpenBudget();
  const ids = chosen.map((t) => t.id);
  const review = chosen.filter(approvable);
  const rejects = chosen.filter(rejectable);
  const matched = chosen.filter((t) => t.review === 'matched');
  const one = chosen.length === 1 ? chosen[0] : null;
  // bulkCategorize leaves splits; a transfer's category follows its accounts, and a tracking account has none.
  const onBudget = (t: Transaction) => view.accounts.find((a) => a.id === t.accountId)?.onBudget !== false;
  const categorizable = chosen.filter((t) => !t.split && !t.transferAccountId && onBudget(t));
  const kept = chosen.length - categorizable.length;
  // Rename payee: the one payee the selected transactions have, as desktop renames the selected row's.
  const payeeIds = new Set(chosen.map((t) => (t.transferAccountId ? null : t.payeeId)));
  const payeeId = payeeIds.size === 1 ? [...payeeIds][0] : null;
  const allPayees = [...view.payees, ...view.hiddenPayees];
  const payee = payeeId ? allPayees.find((p) => p.id === payeeId) : undefined;
  const reviewable = chosen.some((t) => t.review);
  // Match (the web's M): one import waiting for review and one entered by hand, in one account for one amount, neither a split.
  const imported = chosen.filter((t) => t.review === 'imported');
  const byHand = chosen.filter((t) => !t.review);
  const pair =
    chosen.length === 2 &&
    imported.length === 1 &&
    byHand.length === 1 &&
    imported[0].accountId === byHand[0].accountId &&
    imported[0].amount === byHand[0].amount &&
    !imported[0].split &&
    !byHand[0].split
      ? { bank: imported[0].id, user: byHand[0].id }
      : null;
  const clearedTo = clearedToggle(chosen);
  const exportRows = () => {
    const accountName =
      accountId === 'all' ? 'All Accounts' : (view.accounts.find((a) => a.id === accountId)?.name ?? '');
    download(open.export('csv', { register: accountId, name: accountName, query: '', ids }));
  };
  const targets = moveTargets(view.accounts, accountId === 'all' ? null : accountId);
  const moveTo = (to: string) => {
    if (keep({ moveTo: to, ids })) onClear();
  };

  // More: what the buttons leave out.
  const items: MenuItemData<string>[] = [
    ...((reviewable
      ? [{ name: 'reject', text: 'Reject', disabled: !rejects.length }, Menu.line]
      : []) as MenuItemData<string>[]),
    // One item that turns the choice round, as the web's: Cleared unless every one that can be is.
    {
      name: 'cleared',
      text: clearedTo === false ? 'Mark as Uncleared' : 'Mark as Cleared',
      key: 'C',
      disabled: clearedTo === null,
    },
    { name: 'match', text: 'Match', key: 'M', disabled: !pair },
    { name: 'unmatch', text: 'Unmatch', key: '⇧U', disabled: matched.length !== 1 },
    Menu.line,
    { name: 'duplicate', text: 'Duplicate', key: '⇧D' },
    { name: 'recurring', text: 'Make recurring', key: '⇧T', disabled: !one },
    // Once, on its date: only for a day ahead, as YNAB 4 enables it.
    { name: 'move', text: 'Move to scheduled transactions', disabled: !one || one.date <= view.today },
    Menu.line,
    { name: 'memo', text: 'Memo…' },
    { name: 'rename', text: 'Rename payee…', disabled: !payee },
    { name: 'account', text: 'Move to account…', disabled: !targets.length },
    { name: 'export', text: `Export ${chosen.length} Transaction${chosen.length === 1 ? '' : 's'}` },
  ];

  // The bar's buttons, which the right-click menu lists around More's items.
  const actions = [
    ...(reviewable ? [{ name: 'approve', text: 'Approve', disabled: !review.length }] : []),
    { name: 'categorize', text: 'Categorize…', disabled: !categorizable.length },
    { name: 'flag', text: 'Flag…' },
  ];
  const deletion = { name: 'delete', text: 'Delete' };
  const mark = (set: Extract<Change, { selection: string[] }>['set']) => keep({ selection: ids, set });

  /** What a menu's item does, from More or from the right-click menu: what it goes on to ask, or null when it is done. */
  const pick = (n: string): Asks | null => {
    if (n === 'approve') mark({ approved: true });
    else if (n === 'unmatch' && matched[0]) keep(unmatchChange(matched[0].id));
    else if (n === 'cleared' && clearedTo !== null) mark({ cleared: clearedTo });
    else if (n === 'match' && pair) keep({ match: pair });
    else if (n === 'duplicate') keep({ duplicate: ids, today: view.today });
    else if (n === 'export') exportRows();
    else if (n === 'recurring' && one) keep({ toSchedule: one.id, move: false, today: view.today });
    else if (n === 'move' && one) {
      if (keep({ toSchedule: one.id, move: true, today: view.today })) onClear();
    } else return n as Asks;
    return null;
  };

  /** Deletes a list a row at a time, stopping at one that is refused. */
  const remove = (list: Transaction[]) => {
    for (const t of list) if (!keep({ remove: t.id })) break;
    onClear();
  };

  // The selected rows' keys (model/register-keys.ts): C (or ⇧⌘C) cleared or uncleared, ⌘K Approve, Delete asks to delete.
  const onKey = (c: RegisterCommand, askDelete: () => void): boolean => {
    if (c === 'toggle-cleared') {
      const cleared = clearedToggle(chosen);
      if (cleared !== null) mark({ cleared });
      return true;
    }
    if (c === 'approve') {
      if (review.length) mark({ approved: true });
      return true;
    }
    if (c === 'delete') {
      askDelete();
      return true;
    }
    if (c === 'match' && pair) return keep({ match: pair }) || true;
    if (c === 'unmatch' && matched.length === 1) return keep(unmatchChange(matched[0].id)) || true;
    if (c === 'duplicate') return keep({ duplicate: ids, today: view.today }) || true;
    if (c === 'recurring' && one) return keep({ toSchedule: one.id, move: false, today: view.today }) || true;
    return false;
  };

  return {
    actions,
    items,
    deletion,
    pick,
    mark,
    onKey,
    remove,
    rejects,
    /** The one payee they all have, to rename. */
    payee,
    allPayees,
    categorizable,
    kept,
    targets,
    moveTo,
  };
}

export type SelectionActions = ReturnType<typeof useSelectionActions>;
