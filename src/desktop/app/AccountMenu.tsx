// The account's menu at the sidebar's foot, as Claude's desktop keeps its account's: the Dropbox account the budget is
// in, and what belongs to the person and this device rather than the budget: Sync now, Settings, Export, Hide amounts,
// the phone view and signing out (model/menubar.ts accountItems). It is also where sync is seen: a muted line
// under the email says when the budget last synced, or what waits or went wrong, and a dot on the avatar holds while
// something is wrong, after its toast is closed (sync-note.ts). Opening the menu then brings the problem's toast back.
// ⌘S syncs from anywhere. While a sync runs, a turning sync icon sits on the avatar's top corner. On the
// folded sidebar's icons, the initial with its dot and sync icon alone, the line in its tooltip.
import { useEffect, useRef, useState } from 'react';
import { withPlace } from '../../engine/prefs/place';
import { type Site, viewHref } from '../../engine/prefs/site';
import { placeHere } from '../model/place';
import { useDevice, useOpenBudget, useView } from '../data/context';
import { accountItems, isSyncKey } from '../model/menubar';
import { SYNC_TURN_MS, syncHeard, syncNote, syncTurning } from '../model/sync-note';
import { hideAmounts, useAmountsHidden } from '../ui/amounts';
import { navigate } from '../ui/router';
import { Icon, Menu, Popover } from '../kit';
import { showProblem, useProblem, useWaitingSince } from './problem-note';
import { SignOutDialog } from './SignOut';

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The phone view, on this site, at the same place (model/place.ts); the demo's from the demo. */
export const phoneHref = (site: Site) => {
  const { pathname, search } = window.location;
  return withPlace(viewHref(site, 'phone', pathname, search), placeHere(pathname, search));
};

/** The Dropbox account's email, '' until it is read or while it cannot be (offline). */
function useAccountEmail(): string {
  const { account } = useDevice();
  const [email, setEmail] = useState('');
  useEffect(() => {
    if (!account.signedIn()) return;
    let live = true;
    account.email().then(
      (e) => live && setEmail(e),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [account]);
  return email;
}

/**
 * A sync the person asked for (Sync now, ⌘S): it runs, says "Syncing…" for one whole turn at least however quick it
 * is (syncTurning), and is spoken to a screen reader, start and finish (syncHeard).
 */
function useAskedSync() {
  const open = useOpenBudget();
  const [asked, setAsked] = useState<'no' | 'running' | 'done'>('no');
  const [held, setHeld] = useState(0);
  useEffect(() => {
    if (asked !== 'done') return;
    const timer = setTimeout(() => setAsked('no'), 4000);
    return () => clearTimeout(timer);
  }, [asked]);
  useEffect(() => {
    if (!held) return;
    const timer = setTimeout(() => setHeld(0), SYNC_TURN_MS);
    return () => clearTimeout(timer);
  }, [held]);
  const sync = () => {
    setAsked('running');
    setHeld((n) => n + 1);
    void open.sync().then(() => setAsked('done'));
  };
  return { sync, asked, held: held > 0 };
}

export function AccountMenu({ onSignOut }: { onSignOut: () => void }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<'signout' | null>(null);
  const device = useDevice();
  const view = useView();
  const email = useAccountEmail();
  const hidden = useAmountsHidden();
  const problem = useProblem();
  const waitingSince = useWaitingSince();
  const { sync, asked, held } = useAskedSync();
  // "3 min ago" moves on with the clock.
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const syncing = syncTurning({ syncing: view.status.kind === 'syncing', askedRunning: asked === 'running', held });
  // With no budget open there is none being read (the frame stands behind the chooser): the line says nothing.
  const synced = syncNote({
    loaded: view.loaded,
    syncing,
    problem,
    waiting: view.waiting,
    notSent: view.notSent,
    waitingSince,
    lastSync: view.status.lastSync,
  });
  const note = view.path ? synced : { ...synced, line: '' };
  const heard = syncHeard({ asked: asked !== 'no', syncing: asked === 'running', problem: Boolean(problem) });

  // ⌘S syncs, from anywhere, even a field: it types nothing there, and the browser would save the page.
  const syncRef = useRef(sync);
  syncRef.current = sync;
  const busy = useRef(syncing);
  busy.current = syncing;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isSyncKey(e, MAC)) return;
      e.preventDefault();
      if (!busy.current) syncRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Offline before the email is known, the chip still opens the menu: it says "Account" until then.
  const who = email || 'Account';
  const initial = (email.trim()[0] ?? '').toUpperCase();
  const dot = note.tone !== 'ok' ? note.tone : undefined;
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="dd-account k-layer"
        // Its name starts with what it shows, the email then the sync line, so a voice user saying either reaches it.
        aria-label={`${who}, ${note.line}, account menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open && problem) showProblem();
        }}
      >
        {/* The initial is drawn by the stylesheet (data-initial), not written: a letter in the button would be visible text
            its name ("you@example.com, account menu") does not start with, which a voice user saying the name would miss. */}
        <span className="dd-account-avatar" data-initial={initial || undefined} data-tone={dot} aria-hidden="true">
          {!initial && <Icon name="settings" size={14} />}
          {/* While a sync runs, a small turning sync icon on the avatar's top corner. */}
          {syncing && (
            <span className="dd-account-syncing">
              <Icon name="sync" size={9} className="dd-sync-turning" />
            </span>
          )}
        </span>
        <span className="dd-account-text">
          <span className="dd-account-who" dir="auto">
            {who}
          </span>
          {/* A space between them, so the text reads "you@example.com Synced just now", as its name says it, not run together. */}{' '}
          <span className="dd-account-sync" data-tone={dot}>
            {note.line}
          </span>
        </span>
        <Icon name="chevron-down" size={12} className="dd-account-caret" />
      </button>
      <span role="status" className="dd-visually-hidden">
        {heard}
      </span>
      <Popover
        triggerRef={trigger}
        isOpen={open}
        onOpenChange={setOpen}
        placement="top start"
        style={{ minWidth: 240 }}
        toggles
      >
        <Menu
          label="Account"
          items={accountItems({ amountsHidden: hidden, sync: { said: note.menu, syncing }, mac: MAC })}
          onMenuSelect={(n) => {
            setOpen(false);
            if (n === 'sync') sync();
            else if (n === 'settings') navigate({ page: 'settings' });
            else if (n === 'export') navigate({ page: 'settings', section: 'export' });
            else if (n === 'amounts') hideAmounts(!hidden);
            else if (n === 'signout') setDialog('signout');
            else {
              device.view.choose('phone');
              window.location.assign(phoneHref(device.site));
            }
          }}
        />
      </Popover>
      {dialog === 'signout' && <SignOutDialog onClose={() => setDialog(null)} onSignOut={onSignOut} />}
    </>
  );
}
