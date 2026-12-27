// The rows of the Budget tab's "…" menu.
import type { BudgetView } from '../../../engine/budget/session';
import { foldAllShuts } from '../../../engine/budget/view';
import { hideAmountsItem, type MenuItem, menuIcon as icon, settingsItem } from '../../kit';
import { collapsibleGroups, UNCATEGORIZED_CATEGORY, uncategorizedGroup } from './budget-view';
import type { useTabChoices } from './use-tab-choices';

export interface BudgetMenuActions {
  undo: (entry: string) => void;
  showHistory: () => void;
  showBudgets: () => void;
  onSettings: () => void;
  installItem?: MenuItem;
}

export function budgetMenu(
  view: BudgetView,
  month: string | undefined,
  choices: ReturnType<typeof useTabChoices>,
  actions: BudgetMenuActions,
): MenuItem[][] {
  const { hideAmounts, prefs, changePrefs, collapsed, changeCollapsed } = choices;
  const { onSettings, installItem } = actions;
  const groupNames = collapsibleGroups(view.categories, view.hiddenCategories);
  // Counted over the groups the month draws: Uncategorized is one of them only while it holds something.
  const drawn = groupNames.filter(
    (g) =>
      g !== UNCATEGORIZED_CATEGORY.group ||
      uncategorizedGroup(view.months.find((m) => m.month === month)?.categories ?? {}, 'all', view.currency),
  );
  const collapseAll = foldAllShuts(drawn, collapsed);
  // The newest change still in effect is what a plain Undo takes back. A blocked one says why it cannot.
  const history = view.history ?? [];
  const undo = history.find((entry) => !entry.undone);
  return [
    [
      {
        label: collapseAll ? 'Collapse All' : 'Expand All',
        icon: icon(collapseAll ? 'M7 4l5 5 5-5M7 20l5-5 5 5' : 'M7 9l5-5 5 5M7 15l5 5 5-5'),
        onSelect: () => changeCollapsed(new Set(collapseAll ? groupNames : [])),
      },
      {
        label: prefs.bars ? 'Hide Progress Bars' : 'Show Progress Bars',
        icon: icon('M3 9h18v6H3zM3 12h9'),
        onSelect: () => changePrefs({ bars: !prefs.bars }),
      },
    ],
    [
      {
        label: 'Undo',
        detail: undo ? (undo.blocked ? `${undo.label} — ${undo.blocked}` : undo.label) : 'Nothing to undo',
        icon: icon('M9 14L4 9l5-5M4 9h9a5 5 0 0 1 0 10h-3'),
        disabled: !undo || Boolean(undo.blocked),
        onSelect: () => undo && !undo.blocked && actions.undo(undo.id),
      },
      {
        label: 'Recent Moves',
        detail: 'Undo or redo changes',
        icon: icon('M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 7.5V12l3 2'),
        onSelect: actions.showHistory,
      },
    ],
    // The rest of what a budget can do is in Settings, under Plan Settings; assigning is behind Available to Budget.
    [
      {
        label: 'Open Budgets',
        icon: icon('M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z'),
        onSelect: actions.showBudgets,
      },
    ],
    ...(installItem ? [[installItem]] : []),
    [hideAmountsItem(hideAmounts), settingsItem(onSettings)],
  ];
}
