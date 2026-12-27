// Settings, as a sheet opened from the gear on the Activity tab (like most iOS apps), rather than a
// toggle at the bottom of a list. Signing out asks first, from the bottom, and offers to sync what waits.
import { useEffect, useRef, useState } from 'react';
import type { BudgetView } from '../../../engine/budget/session';
import { discardWarning } from '../../../engine/words/receipt';
import { ActionSheet, CloseButton, type IosNavStack, type IosSheet, useElementEvent } from '../../kit';
import { SettingsHome } from './settings-home';
import { SettingsPage, type SettingsPageName } from './settings-page';
import type { BudgetAct } from './settings-pages';

export { discardWarning };

type Action = { kind: 'switch'; path: string } | { kind: 'signout' } | { kind: 'budget'; act: BudgetAct };

export function SettingsSheet({
  view,
  onSync,
  onSyncAll,
  onClose,
  onSwitchBudget,
  onSignOut,
  onBudget,
}: {
  view: BudgetView;
  onSync: () => void;
  /** Syncs every budget with something waiting; resolves to '' when nothing is left, or else why not. */
  onSyncAll: () => Promise<string>;
  onClose: () => void;
  onSwitchBudget: (path: string) => void;
  onSignOut: () => void;
  /** Exports, renames or deletes the open budget, or loads a backup of it, in a sheet of its own once this one has gone. */
  onBudget: (act: BudgetAct) => void;
}) {
  const sheet = useRef<IosSheet>(null);
  const nav = useRef<IosNavStack>(null);
  const [pages, setPages] = useState<SettingsPageName[]>([]);
  const importBusy = useRef(false);
  // Once an import has begun writing, the sheet can't be closed until it finishes.
  useEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const lock = (e: Event) => {
      if (importBusy.current) e.preventDefault();
    };
    el.addEventListener('dismiss', lock);
    return () => el.removeEventListener('dismiss', lock);
  }, []);
  const [asking, setAsking] = useState<Action | null>(null);
  /** Why syncing first left something waiting; '' before it is tried. */
  const [why, setWhy] = useState('');
  const [syncingFirst, setSyncingFirst] = useState(false);
  // The chosen action runs once the sheet has gone.
  const chosen = useRef<Action | null>(null);
  useElementEvent(sheet, 'closed', () => {
    onClose();
    const action = chosen.current;
    if (action?.kind === 'switch') onSwitchBudget(action.path);
    if (action?.kind === 'signout') onSignOut();
    if (action?.kind === 'budget') onBudget(action.act);
  });
  useElementEvent<{ page: HTMLElement }>(nav, 'pop', ({ page }) => {
    if (page.dataset.page === 'import-budget' && importBusy.current) return;
    setPages((p) => {
      const i = p.lastIndexOf(page.dataset.page as SettingsPageName);
      return i < 0 ? p : p.slice(0, i);
    });
  });
  const push = (page: SettingsPageName) => setPages((p) => [...p, page]);
  const run = (action: Action) => {
    chosen.current = action;
    setAsking(null);
    sheet.current?.close();
  };
  // What waits for this budget stays on the phone while another is open, so switching never asks.
  const pick = (path: string) => (path === view.path ? nav.current?.pop() : run({ kind: 'switch', path }));
  const warning = discardWarning(view);
  // Signing out drops what waits in every budget, so it is sent first if the person says so, and the sign-out
  // goes ahead only once nothing is left; otherwise they are asked again, told why.
  const syncFirst = async () => {
    setAsking(null);
    setSyncingFirst(true);
    const left = await onSyncAll();
    setSyncingFirst(false);
    setWhy(left);
    if (left) setAsking({ kind: 'signout' });
    else run({ kind: 'signout' });
  };

  return (
    <ios-sheet ref={sheet} label="Settings">
      <ios-nav-stack ref={nav}>
        <CloseButton />
        <ios-page heading="Settings">
          <SettingsHome
            view={view}
            push={push}
            onSync={onSync}
            signingOut={syncingFirst}
            onSignOut={() => {
              setWhy('');
              setAsking({ kind: 'signout' });
            }}
          />
        </ios-page>
        {pages.map((page) => (
          <SettingsPage
            key={page}
            page={page}
            view={view}
            push={push}
            onPick={pick}
            onOpen={(path) => run({ kind: 'switch', path })}
            onAct={(act) => run({ kind: 'budget', act })}
            fromImport={pages.includes('import-budget')}
            importBusy={importBusy}
          />
        ))}
      </ios-nav-stack>
      <ActionSheet
        open={asking !== null}
        title={[why, warning].filter(Boolean).join(' ') || undefined}
        action={asking?.kind === 'signout' ? 'Sign Out' : 'Switch Budget'}
        other={asking?.kind === 'signout' && warning ? { label: 'Sync First', run: () => void syncFirst() } : undefined}
        onAction={() => asking && run(asking)}
        onCancel={() => setAsking(null)}
      />
    </ios-sheet>
  );
}
