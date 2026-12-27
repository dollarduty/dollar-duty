// The counts the sidebar shows (model/attention.ts): each account's transactions to approve or to categorize beside
// it. Read once per view, from the engine's register search, the same one the register's buttons list.
import { useMemo } from 'react';
import { attentionByAccount, NEEDS_CATEGORY, TO_APPROVE } from '../model/attention';
import { useOpenBudget, useView } from './context';

export interface Attention {
  /** By account id: its transactions to approve or to categorize, each counted once. */
  accounts: Map<string, number>;
}

const NONE: Attention = { accounts: new Map() };

export function useAttention(): Attention {
  const view = useView();
  const open = useOpenBudget();
  return useMemo(() => {
    // Before the budget is read there is nothing to count, and no count is shown that is not the budget's.
    if (!view.loaded) return NONE;
    return {
      accounts: attentionByAccount(open.search('all', TO_APPROVE).rows, open.search('all', NEEDS_CATEGORY).rows),
    };
  }, [view, open]);
}
