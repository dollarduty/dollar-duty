// What a change did, as a fact for the person to read. The screens word it; the budget only says which.

export type CategoryDone =
  | 'category-added'
  | 'category-saved'
  | 'category-hidden'
  | 'category-shown'
  | 'category-deleted'
  | 'category-moved'
  | 'group-added'
  | 'group-saved'
  | 'group-hidden'
  | 'group-deleted'
  | 'group-moved'
  | 'category-name-taken'
  | 'category-name-invalid'
  | 'category-on-desktop'
  | 'reorder-on-desktop'
  | 'note-saved'
  | 'note-removed';

export type PayeeDone =
  | 'payee-saved'
  | 'payee-combined'
  | 'payee-hidden'
  | 'payee-shown'
  | 'payee-name-invalid'
  | 'payee-on-desktop'
  | 'payee-rule-saved'
  | 'payee-rule-removed'
  | 'payee-rule-invalid'
  | 'payees-renamed'
  | 'payees-none-to-rename'
  | 'payee-category-saved';

export type ReconcileDone = 'account-reconciled' | 'reconcile-unbalanced' | 'balance-adjusted' | 'reconcile-undone';

export type ScheduleDone =
  | 'schedule-added'
  | 'schedule-saved'
  | 'schedule-deleted'
  | 'schedule-entered'
  | 'schedule-skipped'
  | 'scheduled-entered-due'
  | 'schedule-on-desktop';

export type Done =
  | 'transaction-saved'
  | 'transaction-deleted'
  | 'changes-saved'
  | 'marked-cleared'
  | 'marked-uncleared'
  | 'budgeted-changed'
  | 'money-moved'
  | 'note-saved'
  | 'note-removed'
  | 'account-added'
  | 'account-name-taken'
  | 'account-saved'
  | 'account-hidden'
  | 'account-shown'
  | 'account-deleted'
  | 'account-in-use'
  | 'account-moved'
  | CategoryDone
  | PayeeDone
  | ReconcileDone
  | ScheduleDone
  | 'split-on-desktop'
  | 'split-line-side'
  | 'transaction-approved'
  | 'transactions-approved'
  | 'transactions-categorized'
  | 'flag-changed'
  | 'memo-changed'
  | 'transactions-duplicated'
  | 'matched'
  | 'moved-to-scheduler'
  | 'schedule-after-sync'
  | 'moved-to-account'
  | 'transfer-into-account'
  | 'reconciled-one-at-a-time'
  | 'match-on-desktop'
  | 'debt-on-desktop'
  | 'transactions-imported'
  | 'nothing-imported'
  | 'unmatched'
  | 'overspending-changed'
  | 'formats-changed'
  | 'budget-filled'
  | 'nothing-to-fill';
