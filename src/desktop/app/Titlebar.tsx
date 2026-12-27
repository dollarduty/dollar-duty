// Actual's title bar (desktop-client/src/components/Titlebar.tsx): Back and Forward at the start in the installed window. No
// menu bar: the budget's menu is its name here (BudgetMenu.tsx), the account's is at the sidebar's foot
// (AccountMenu.tsx), and so is sync: its state under the email, Sync now in the menu, problems in toasts that stay until
// closed (Notifications.tsx).
// Undo and Redo are on the budget over its categories (BudgetPage), and a change's toast offers its Undo. It runs the
// window's whole width, above the sidebar. Cmd-Z and Cmd-Shift-Z work anywhere outside a text field, and Cmd-[ and
// Cmd-] move between pages.
import { useEffect } from 'react';
import { useOpenBudget, useView } from '../data/context';
import { redoTarget, undoTarget } from '../model/undo';
import {
  find,
  foldSidebar,
  TITLEBAR_PAGE_SLOT,
  toggleInspector,
  useInspectorShown,
  useSidebarFolded,
} from '../ui/commands';
import { useOwnWindow } from '../ui/installed';
import { goBack, goForward, type Route } from '../ui/router';
import { hideAmounts, useAmountsHidden } from '../ui/amounts';
import { toggleAppearance, useShownAppearance } from './appearance';
import { HelpMenu } from './HelpMenu';
import { MonthsButton } from './MonthsButton';
import { type BudgetActions, BudgetName } from './BudgetMenu';
import { SidebarToggle } from './SidebarToggle';
import { inspectorKeyLabel, isInspectorKey } from '../model/menubar';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
import { PageNav } from './PageNav';
import { IconButton, Tooltip } from '../kit';

function titleOf(route: Route, accountName: (id: string) => string): string {
  if (route.page === 'accounts') return route.accountId === 'all' ? 'All accounts' : accountName(route.accountId);
  return route.page[0].toUpperCase() + route.page.slice(1);
}

export function Titlebar({ route, budget }: { route: Route; budget: BudgetActions }) {
  const open = useOpenBudget();
  const view = useView();
  const folded = useSidebarFolded();
  const own = useOwnWindow();
  const inspector = useInspectorShown();
  const amountsHidden = useAmountsHidden();
  const appearance = useShownAppearance();
  const { history } = view;
  const undo = undoTarget(history);
  const redo = redoTarget(history);

  // Cmd-[ and Cmd-] go back and forward, as in a browser; kept out of text fields, where they mean nothing to type.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== '[' && e.key !== ']')) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      if (e.key === '[') goBack();
      else goForward();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ⌘\ folds or unfolds the sidebar, and ⌘F on a page whose search is a field of its own goes to it (the budget answers
  // its own ⌘F); both kept out of text fields.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === '\\') {
        e.preventDefault();
        foldSidebar(!folded);
      } else if (e.key.toLowerCase() === 'f' && route.page !== 'budget' && document.querySelector('[data-dd-find]')) {
        e.preventDefault();
        find();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [folded, route.page]);

  // ⌘. (Ctrl+.) shows or hides the budget's inspector, as its button does; anywhere the budget has one, even in a
  // field, where the key types nothing.
  useEffect(() => {
    if (inspector === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isInspectorKey(e, MAC)) return;
      e.preventDefault();
      toggleInspector();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspector]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      const entry = e.shiftKey ? redo : undo;
      if (!entry) return;
      e.preventDefault();
      open.undoOrRedo(entry);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, undo, redo]);

  const title = titleOf(
    route,
    (id) => [...view.accounts, ...view.hiddenAccounts].find((a) => a.id === id)?.name ?? 'Account',
  );
  // The page's name, which Actual's pages show in their own headers, names the browser tab.
  useEffect(() => {
    document.title = `${title} · Dollar Duty`;
  }, [title]);

  return (
    <div className="dd-titlebar">
      <div className="dd-titlebar-start">
        {/* Back and Forward first, as a browser's, at a place the sidebar never moves (PageNav.tsx). */}
        <PageNav />
        {/* The sidebar's button: here in the installed window, right after them; in a tab it is over the window's corner
          (App.tsx), above the sidebar. */}
        {own && <SidebarToggle folded={folded} />}
        {/* The open budget's name, as a document's is in an editor's title bar; its path stays in the tooltip (BudgetName). */}
        {view.name && <BudgetName name={view.name} path={view.path} {...budget} />}
      </div>
      {/* A page's own controls, drawn into it by the page: the budget's month strip, in the middle, over its months. */}
      <div id={TITLEBAR_PAGE_SLOT} className="dd-titlebar-page" />
      <div className="dd-titlebar-end">
        {/* The budget's inspector, shown and hidden from here, drawn as the panel it opens at this end (BudgetPage). */}
        {/* Light or dark: the icon is the look a press turns to (a moon in light, a sun in dark), as on most sites' bars. */}
        <Tooltip text={appearance === 'dark' ? 'Switch to light appearance' : 'Switch to dark appearance'}>
          <IconButton
            icon={appearance === 'dark' ? 'sun' : 'moon'}
            size={16}
            label="Dark appearance"
            aria-pressed={appearance === 'dark'}
            onPress={toggleAppearance}
          />
        </Tooltip>
        <Tooltip text={amountsHidden ? 'Show amounts' : 'Hide amounts'}>
          <IconButton
            icon={amountsHidden ? 'eye-off' : 'eye'}
            size={16}
            label="Hide amounts"
            aria-pressed={amountsHidden}
            onPress={() => hideAmounts(!amountsHidden)}
          />
        </Tooltip>
        <MonthsButton />
        {inspector !== null && (
          <Tooltip text={`${inspector ? 'Hide inspector' : 'Show inspector'}  ${inspectorKeyLabel(MAC)}`}>
            <IconButton
              icon="inspector"
              size={16}
              label={inspector ? 'Hide inspector' : 'Show inspector'}
              aria-keyshortcuts={MAC ? 'Meta+.' : 'Control+.'}
              onPress={toggleInspector}
            />
          </Tooltip>
        )}
        {/* Last, so it stays in the corner whichever of the others the page has. */}
        <HelpMenu page={route.page} />
      </div>
    </div>
  );
}
