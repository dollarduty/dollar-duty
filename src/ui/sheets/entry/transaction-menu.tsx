// A transaction's menu, opened by touch and hold on its row in a register or in Activity (kit/hold-menu.tsx). Its
// words are the desktop's menu for selected transactions (desktop/accounts/SelectionMenu.tsx), and the entry sheet's
// Delete Transaction.
import type { Change } from '../../../engine/budget/changes';
import type { Transaction } from '../../../engine/budget/model';
import { type MenuItem, menuIcon } from '../../kit';

const icons = {
  cleared: menuIcon('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM14.5 9a3.5 3.5 0 1 0 0 6'),
  approve: menuIcon('M5 12.5l4.5 4.5L19 7.5'),
  duplicate: menuIcon('M8 8h12v12H8zM16 8V4H4v12h4'),
  delete: menuIcon('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'),
};

/** The menu of `t`, or none while it is waiting to be written. */
export function transactionMenu(
  t: Transaction,
  today: string,
  onChange: (change: Change) => void,
): MenuItem[][] | null {
  if (t.state === 'waiting') return null;
  return [
    [
      // A reconciled transaction is locked: it is unlocked in its sheet, which warns first, as the desktop does.
      ...(t.reconciled
        ? []
        : [
            {
              label: t.cleared ? 'Mark as Uncleared' : 'Mark as Cleared',
              icon: icons.cleared,
              onSelect: () => onChange({ edit: t.id, set: { cleared: !t.cleared } }),
            },
          ]),
      ...(t.review ? [{ label: 'Approve', icon: icons.approve, onSelect: () => onChange({ approve: t.id }) }] : []),
      { label: 'Duplicate', icon: icons.duplicate, onSelect: () => onChange({ duplicate: [t.id], today }) },
    ],
    [
      {
        label: 'Delete Transaction',
        icon: icons.delete,
        destructive: true,
        onSelect: () => onChange({ remove: t.id }),
      },
    ],
  ];
}
