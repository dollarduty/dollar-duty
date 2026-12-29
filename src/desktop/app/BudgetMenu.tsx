// The budget's name, at the start of the title bar on every page, so which budget is open is always in sight: the
// budget's menu, to switch (or quickly reopen a recent one), import or create a budget, rename or delete it, or make a
// fresh start from it. What belongs to the person and this device rather than the budget
// (Settings, Hide amounts, signing out) is the account's menu (AccountMenu.tsx).
import { useRef, useState } from 'react';
import { budgetEntries } from '../../views/budget-actions';
import { freshStartWords } from '../model/menubar';
import { LINE } from '../model/menu-items';
import { Button, Icon, Menu, type MenuItemData, Popover } from '../kit';
import { quickRecents, storedRecents } from '../data/recents';
import { FreshStartDialog } from './FreshStart';
import { DeleteBudgetDialog, RenameBudgetDialog } from './RenameDelete';

/** The folders a budget's file sits in, outermost first: "/YNAB/Real~857CD6CE.ynab4" is ["YNAB"]. */
export function budgetFolders(path: string): string[] {
  return path.split('/').filter(Boolean).slice(0, -1);
}

/** What the budget's menu asks of the app. */
export interface BudgetActions {
  onSwitch: () => void;
  onImport: () => void;
  onNew: () => void;
  onOpen?: (path: string) => void;
}

/** Until the budget is read (`name` ''), the icon with no menu. */
export function BudgetName({
  name,
  path = '',
  onSwitch,
  onImport,
  onNew,
  onOpen,
}: { name: string; path?: string } & BudgetActions) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<'rename' | 'delete' | 'fresh-start' | null>(null);
  const folders = budgetFolders(path);
  const recents = quickRecents(storedRecents(), path);
  const items = [
    ...recents.map((r) => ({
      name: `recent:${r.path}`,
      text: (
        <>
          <bdi>{r.name}</bdi>
          {r.folder && (
            <>
              {' '}
              <span className="k-menu-key">
                <bdi>{r.folder}</bdi>
              </span>
            </>
          )}
        </>
      ),
      textValue: r.folder ? `${r.name} ${r.folder}` : r.name,
    })),
    ...(recents.length > 0 ? [LINE] : []),
    { name: 'switch', text: 'Switch budget…' },
    ...budgetEntries({ import: onImport, new: onNew }).map((e) => ({ name: e.kind, text: e.label })),
    { name: 'rename', text: 'Rename budget…' },
    { name: 'delete', text: 'Delete budget…' },
    { name: 'fresh-start', text: freshStartWords },
  ] as MenuItemData<string>[];
  // The button shows only the name; the whole path is in the tooltip and the folder and name in the accessible name.
  return (
    <>
      <Button
        ref={trigger}
        variant="bare"
        onPress={() => setOpen(!open)}
        aria-label={`${[...folders, name].join(' / ')} menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="dd-budget-name"
      >
        <span className="dd-budget-path" title={path || name}>
          <bdi className="dd-budget-file">{name}</bdi>
        </span>
        <Icon name="caret" size={8} style={{ marginInlineStart: 5, flexShrink: 0 }} />
      </Button>
      <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom" toggles>
        <Menu
          items={items}
          onMenuSelect={(n) => {
            setOpen(false);
            if (n.startsWith('recent:')) onOpen?.(n.slice('recent:'.length));
            else if (n === 'switch') onSwitch();
            else if (n === 'import') onImport();
            else if (n === 'new') onNew();
            else if (n === 'rename' || n === 'delete' || n === 'fresh-start') setEditing(n);
          }}
        />
      </Popover>
      {editing === 'rename' && <RenameBudgetDialog onClose={() => setEditing(null)} />}
      {editing === 'delete' && <DeleteBudgetDialog onClose={() => setEditing(null)} />}
      {editing === 'fresh-start' && <FreshStartDialog onClose={() => setEditing(null)} />}
    </>
  );
}
