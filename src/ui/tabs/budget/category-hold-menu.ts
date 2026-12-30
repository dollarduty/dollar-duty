// A category row's own menu (touch and hold), in YNAB's order: the things done to a category, then the category itself.
import type { Category, Month } from '../../../engine/budget/model';
import { type Change, HIDE_CATEGORY } from '../../../engine/budget/changes';
import { cardOfPayment } from '../../../engine/budget/plan';
import type { Saved } from '../../../engine/budget/session';
import type { MenuItem } from '../../kit';
import { UNCATEGORIZED_CATEGORY } from './budget-view';
import { categoryMenuIcons as icons } from './category-menu';
import { askCategory, askHide } from './edit-list';
import { notePreview } from './note-preview';
import type { PlanSheet } from './plan-sheet';
import type { MonthSource } from './use-month-rows';

export interface RowMenuContext {
  view: MonthSource;
  month: string;
  summary: Month;
  debtIds: ReadonlySet<string>;
  money: (n: number) => string;
  onChange: (change: Change) => Saved | undefined;
  onSheet: (sheet: PlanSheet) => void;
}

export function categoryHoldMenu(
  c: Category,
  { view, month, summary, debtIds, money, onChange, onSheet }: RowMenuContext,
): MenuItem[][] | null {
  if (c.id === UNCATEGORIZED_CATEGORY.id) return null;
  const note = c.note ?? '';
  const isHidden = view.hiddenCategories.some((h) => h.id === c.id);
  const cardId = view.accounts ? cardOfPayment({ accounts: view.accounts, rules: view.rules ?? 'ynab4' }, c.id) : null;
  return [
    [
      { label: 'Add Transaction', icon: icons.add, onSelect: () => onSheet({ kind: 'add', categoryId: c.id }) },
      ...(cardId
        ? [{ label: 'Record Payment', icon: icons.pay, onSelect: () => onSheet({ kind: 'payment', cardId }) }]
        : []),
      {
        label: 'View Activity',
        icon: icons.activity,
        onSelect: () => onSheet({ kind: 'transactions', month, category: c }),
      },
      {
        label: 'Move Money',
        icon: icons.move,
        onSelect: () =>
          onSheet({ kind: 'move', month, category: c, categories: summary.categories, money, onMove: onChange }),
      },
      ...(c.income
        ? []
        : [
            {
              label: view.targets?.[c.id] ? 'Edit Target' : 'Create Target',
              icon: icons.target,
              onSelect: () => onSheet({ kind: 'transactions', month, category: c, target: true }),
            },
          ]),
    ],
    [
      {
        // The note itself leads, so a hold reads it without opening anything; the row only carries a quiet glyph.
        label: note ? notePreview(note) : 'Add Note',
        detail: note ? 'Edit Note' : undefined,
        icon: icons.note,
        onSelect: () =>
          onSheet({
            kind: 'note',
            title: c.name,
            note,
            onSave: (text) => onChange({ categoryNote: c.id, note: text ?? '' }),
          }),
      },
      { label: 'Edit Category', icon: icons.edit, onSelect: () => onSheet({ kind: 'editCategory', id: c.id }) },
    ],
    // As desktop's name card offers: out of sight, or gone. A card's payment category is its account's, so it can't be deleted.
    [
      {
        label: isHidden ? 'Show Category' : HIDE_CATEGORY,
        icon: isHidden ? icons.show : icons.hide,
        onSelect: () => {
          const change = { editCategory: c.id, set: { hidden: !isHidden } };
          const confirm = askHide(view, month, change, money);
          if (confirm) onSheet({ kind: 'confirm', confirm });
          else onChange(change);
        },
      },
      ...(debtIds.has(c.id)
        ? []
        : [
            {
              label: 'Delete Category',
              icon: icons.remove,
              destructive: true,
              onSelect: () => onSheet({ kind: 'confirm', confirm: askCategory(c, !isHidden) }),
            },
          ]),
    ],
  ];
}
