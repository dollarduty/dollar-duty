import type { Category, CategoryMonth } from '../../../engine/budget/model';
import type { Change } from '../../../engine/budget/changes';
import type { Saved } from '../../../engine/budget/session';
import type { Confirm } from './edit-list';

/**
 * A sheet the month's list asks the tab to show, with what it needs to do its work: writing a note, moving
 * money out of or into a category, or assigning money from Available to Budget. The list never draws these; the tab does.
 */
export type PlanSheet =
  | { kind: 'note'; title: string; note: string; onSave: (note: string | null) => Saved | undefined }
  | {
      kind: 'move';
      month: string;
      category: Category;
      categories: Record<string, CategoryMonth>;
      money: (n: number) => string;
      onMove: (change: Change) => Saved | undefined;
    }
  /** The month's overspent categories, from the Cover bar under Available to Budget, to pick one to cover. */
  | { kind: 'cover'; month: string }
  /** With `target`, it opens on the category's target. */
  | { kind: 'transactions'; month: string; category: Category; target?: boolean }
  | { kind: 'assign'; month: string }
  /** A new transaction with the category already picked. */
  | { kind: 'add'; categoryId: string }
  /** A payment to a card, from its payment category. */
  | { kind: 'payment'; cardId: string }
  /** Edit Categories, opened on one category's page. */
  | { kind: 'editCategory'; id: string }
  /** A question before a change, from the bottom of the screen. */
  | { kind: 'confirm'; confirm: Confirm };
