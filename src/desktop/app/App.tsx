// The desktop app: sign-in and the budget chooser until a budget is open, then Actual's frame (sidebar, title bar,
// page) over it. The landing page at / begins the sign-in; Dropbox sends it back to /, which finishes it and comes on to
// /budget signed in (src/main.tsx).
// The phone view is on this same origin: one sign-in, one device and one copy of the budget for both.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { followForReports, noteScreen } from '../../feedback/trail';
import { NEW_BUDGET_CHOICES, starterBudget } from '../../engine/edit';
import { starterOf } from '../../engine/prefs/starter';
import { listingWords } from '../../engine/words/problem';
import { AccountPage } from '../accounts/AccountPage';
import { ScheduleEditor } from '../schedules/ScheduleEditor';
import { BudgetPage } from '../budget/BudgetPage';
import { useBudgets, useDevice, useOpenBudget, useView } from '../data/context';
import { recalled, remember } from '../data/choices';
import { forgetRecent, listedRecent, noteBudgetListing, parentFolder, recordRecent } from '../data/recents';
import { useBudgetEntry } from '../../views/budget-actions';
import { BudgetChooser, BudgetEntryOverlay } from './BudgetChooser';
import { ImportTour } from './ImportTour';
import { onFoldSidebar, publishSidebarFolded } from '../ui/commands';
import { Notifications } from './Notifications';
import { ViewOffer } from './ViewOffer';
import { closeSettings, hrefOf, navigate, replaceRoute, useRoute, useSettingsRoute } from '../ui/router';
import { redone, resetUndoneAdds, undone } from '../model/undone-add';
import { Sidebar } from './Sidebar';
import { useOwnWindow } from '../ui/installed';
import { Titlebar } from './Titlebar';
import { SidebarEdge } from './SidebarEdge';
import { SidebarToggle } from './SidebarToggle';
import { SIDEBAR_WIDTH_KEY, storedWidth } from '../model/sidebar-width';
import { useAttention } from '../data/attention';
import { useScrollbarInset } from './scrollbar-inset';
import { Button, LaunchOverlay, Paragraph, Stack, Text } from '../kit';
import { ChooseDevice } from './ChooseDevice';
import { leave } from './sign-out';
import { useUnsyncedGuard } from './unsynced-guard';
import { Reading } from './Reading';
import { useReadingHold } from './useReadingHold';
import { useBarLeast } from '../ui/bar-least';
import { pictureMove } from '../ui/picture-move';
import { Centered } from './Centered';

// The pages read less often load when first opened, so the budget and registers come up sooner; Reports brings recharts.
const LoanChart = lazy(() => import('../reports/LoanChart').then((m) => ({ default: m.LoanChart })));
const PayeesPage = lazy(() => import('../payees/PayeesPage').then((m) => ({ default: m.PayeesPage })));
const ReportsPage = lazy(() => import('../reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const SchedulesPage = lazy(() => import('../schedules/SchedulesPage').then((m) => ({ default: m.SchedulesPage })));
const SettingsWindow = lazy(() => import('./SettingsWindow').then((m) => ({ default: m.SettingsWindow })));

export function App() {
  return (
    <Stack style={{ height: '100%' }}>
      <Stack style={{ flex: 1, minHeight: 0 }}>
        <Main />
      </Stack>
    </Stack>
  );
}

/** The page's one sign-in finish. The code Dropbox sends back works once, and the effect runs twice in development
 *  (StrictMode): a second finish found no code, said "done", and SignedOut left for the landing page mid-sign-in. */
let signingIn: Promise<boolean> | undefined;

function Main() {
  const { account, settings } = useDevice();
  const budgets = useBudgets();
  useEffect(() => followForReports('desktop', budgets), [budgets]);
  const open = useOpenBudget();
  // Signing out: the page says so until this browser is emptied, then leaves for the landing page.
  const [leaving, setLeaving] = useState(false);
  const signOut = () => {
    setLeaving(true);
    void leave(budgets, account).then(() => window.location.replace('/'));
  };
  // A sign-in Dropbox has just sent the person back from: finish it, then redraw, as the account is not in the view.
  const [signIn, setSignIn] = useState<{ finishing: boolean; failure: string }>({ finishing: true, failure: '' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, on the page Dropbox came back to
  useEffect(() => {
    signingIn ??= account.finishSignIn();
    signingIn.then(
      () => setSignIn({ finishing: false, failure: '' }),
      (e) => setSignIn({ finishing: false, failure: String((e as Error)?.message ?? e) }),
    );
  }, []);
  const view = useView();
  useUnsyncedGuard(view);
  // The budget menu's "Switch budget": the chooser over the open budget, which stays open until another is picked.
  const [switching, setSwitching] = useState(false);
  // The budget menu's Import budget and New budget, over the open budget until they are cancelled or open one.
  const { entry, open: openEntry, close: closeEntry } = useBudgetEntry();
  // A budget is open, so an ask for one from the landing page is answered (engine/prefs/starter.ts).
  useEffect(() => {
    if (view.path) starterOf(settings).answered();
  }, [settings, view.path]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another budget open ends the switch
  useEffect(() => setSwitching(false), [view.path]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another budget open ends the entry form
  useEffect(() => closeEntry(), [view.path]);
  // Undoing a transaction just added from a register's new row reopens that row with what was typed (model/undone-add.ts),
  // on the register it was added from; Redo closes the draft again. Another budget forgets the rows.
  useEffect(() => {
    resetUndoneAdds();
    return budgets.watch(({ budget, told }) => {
      if (budget !== open.path) return;
      for (const r of told) {
        if (r.kind === 'undone') {
          const back = undone(r.entry);
          if (back) navigate({ page: 'accounts', accountId: back.page });
        } else if (r.kind === 'redone') redone(r.entry);
      }
    });
  }, [budgets, open.path]);
  // Every budget that finishes opening on this device is remembered for the title bar's quick switch (this browser only).
  useEffect(() => {
    if (view.path && view.name && view.loaded) recordRecent(view.path, view.name);
  }, [view.path, view.name, view.loaded]);
  // A recent in the budget menu opens directly, without the chooser. A budget gone from Dropbox (or a first open that
  // fails) falls back to the normal Switch screen over the budget that was open, never a dead end.
  const openRecent = async (at: string) => {
    if (!at || at === open.path) return;
    const known = listedRecent(at);
    if (known === 'missing') {
      forgetRecent(at);
      setSwitching(true);
      return;
    }
    if (known === 'unknown') {
      const folder = parentFolder(at);
      const found = await budgets.find(folder);
      if (!found.problem) {
        noteBudgetListing(folder, found.choices);
        if (!found.choices.some((c) => c.kind === 'budget' && c.path === at)) {
          forgetRecent(at);
          setSwitching(true);
          return;
        }
      }
    }
    const previous = open.path;
    const opened = await budgets.open(at);
    const got = opened.view();
    const missing =
      got.status.problem?.kind === 'failed' && /not[_ ]?found|no such file|enoent/i.test(got.status.problem.reason);
    if ((!got.loaded && Boolean(got.status.problem)) || missing) {
      forgetRecent(at);
      if (previous && previous !== at) await budgets.open(previous);
      setSwitching(true);
    }
  };
  if (leaving)
    return (
      <Centered>
        <Text style={{ color: 'var(--d-muted)' }}>Signing out…</Text>
      </Centered>
    );
  if (signIn.finishing && !account.signedIn()) return <Waiting />;
  // Signed out, the landing page at / on this host signs in (the dev server's too), and Dropbox sends it back here.
  if (!account.signedIn()) return <SignedOut failure={signIn.failure} />;
  if (!open.path || !view.path) return <Starting onSignOut={signOut} />;
  return (
    <>
      <Frame
        key={view.path}
        onSwitch={() => setSwitching(true)}
        onOpen={(at) => void openRecent(at)}
        onImport={() => openEntry('import')}
        onNew={() => openEntry('new')}
        onSignOut={signOut}
      />
      {switching && <BudgetChooser current={open.path} onCancel={() => setSwitching(false)} />}
      {entry && <BudgetEntryOverlay kind={entry} current={open.path} onClose={closeEntry} />}
    </>
  );
}

/** Signed out: back to the landing page, unless a sign-in Dropbox sent back here failed, which says why first. */
function SignedOut({ failure }: { failure: string }) {
  useEffect(() => {
    if (!failure) window.location.replace('/');
  }, [failure]);
  if (!failure) return null;
  return (
    <Centered>
      <Paragraph style={{ color: 'var(--d-neg-fg)' }}>{failure}</Paragraph>
      <Button variant="primary" onPress={() => window.location.assign('/')}>
        Back to Dollar Duty
      </Button>
    </Centered>
  );
}

/** The app with no budget in it, behind whatever has to be said or chosen before one is open: the frame and the page's
 *  placeholder, which the budget then fills. Nothing in it can be pressed. `still` when nothing is being read. */
function Waiting({ still = false }: { still?: boolean }) {
  const nothing = () => {};
  return (
    <div className="dd-waiting" inert data-still={still ? '' : undefined}>
      <Frame idle={still} onSwitch={nothing} onOpen={nothing} onImport={nothing} onNew={nothing} onSignOut={nothing} />
    </div>
  );
}

/** Nothing open yet: the budget edited last opens (Budgets.start). With none in the YNAB folder, someone who came from
 *  the landing page's "Open or create a budget" gets the starter budget; for anyone else nothing is written, and the
 *  chooser offers Import, New budget and the demo. Otherwise switching is the budget menu's. */
function Starting({ onSignOut }: { onSignOut: () => void }) {
  const budgets = useBudgets();
  const { settings } = useDevice();
  const [problem, setProblem] = useState('');
  const [empty, setEmpty] = useState(false);
  const [tries, setTries] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Try again starts again
  useEffect(() => {
    let live = true;
    setProblem('');
    setEmpty(false);
    const starter = starterOf(settings);
    const kept = settings.section(NEW_BUDGET_CHOICES.name, NEW_BUDGET_CHOICES.defaults).get();
    const budget = starterBudget(kept, navigator.language);
    const first = starter.asked() ? { budget, made: starter.made } : undefined;
    void budgets.start(first).then((p) => {
      if (!live) return;
      setEmpty(p?.kind === 'no-budget');
      setProblem(p && p.kind !== 'no-budget' ? listingWords(p) : '');
    });
    return () => {
      live = false;
    };
  }, [budgets, tries]);
  return (
    <>
      <Waiting still={empty || problem !== ''} />
      {empty && <BudgetChooser current="" />}
      {problem && (
        <LaunchOverlay label="Your budget could not be opened">
          <Paragraph style={{ color: 'var(--d-neg-fg)', marginTop: 0 }}>{problem}</Paragraph>
          <Stack row gap={8}>
            <Button variant="primary" onPress={() => setTries((n) => n + 1)}>
              Try again
            </Button>
            <Button onPress={onSignOut}>Sign out</Button>
          </Stack>
        </LaunchOverlay>
      )}
    </>
  );
}

/** Folded or not. The key is from when it folded to a rail of icons, so a browser that had it folded still does. */
const FOLD_KEY = 'dd.desktop.sidebarRail';

/** The sidebar's width kept in this browser (its edge was dragged), or null for the stylesheet's default. */
function keptWidth(): number | null {
  try {
    return storedWidth(localStorage.getItem(SIDEBAR_WIDTH_KEY));
  } catch {
    return null;
  }
}
function keepWidth(w: number | null): void {
  try {
    if (w === null) localStorage.removeItem(SIDEBAR_WIDTH_KEY);
    else localStorage.setItem(SIDEBAR_WIDTH_KEY, String(w));
  } catch {
    // Storage is blocked: the width lasts the visit.
  }
}

function Frame({
  idle = false,
  onSwitch,
  onOpen,
  onImport,
  onNew,
  onSignOut,
}: {
  idle?: boolean;
  onSwitch: () => void;
  onOpen: (path: string) => void;
  onImport: () => void;
  onNew: () => void;
  onSignOut: () => void;
}) {
  const route = useRoute();
  const settings = useSettingsRoute();
  // A problem report says which page it came from.
  const reportScreen = settings
    ? 'settings'
    : route.page === 'reports'
      ? `reports-${route.tab ?? 'spending'}`
      : route.page;
  useEffect(() => noteScreen(reportScreen), [reportScreen]);
  // Folded, the sidebar is a rail of its icons (chrome.css); kept in this browser.
  const [folded, setFolded] = useState(() => recalled(FOLD_KEY));
  const fold = (on: boolean) => {
    remember(FOLD_KEY, on);
    pictureMove('sideMove', () => setFolded(on));
  };
  // The sidebar's width, from its edge (SidebarEdge); kept when the drag ends, not on every move.
  const [sideWidth, setSideWidth] = useState(keptWidth);
  const widthTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const resize = (w: number | null) => {
    setSideWidth(w);
    clearTimeout(widthTimer.current);
    widthTimer.current = setTimeout(() => keepWidth(w), 200);
  };
  const view = useView();
  const open = useOpenBudget();
  const attention = useAttention();
  // The sidebar follows the user's choice only: a narrower window never folds it. Its button, ⌘\ and its edge
  // dragged past the fold fold it; the same button and ⌘\ bring it back (SidebarToggle.tsx).
  useEffect(() => publishSidebarFolded(folded), [folded]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: fold only sets state and storage
  useEffect(() => onFoldSidebar(fold), []);
  const own = useOwnWindow();
  const shell = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  useScrollbarInset(shell, area);
  // The frame (title bar and page) is never narrower than the title bar needs; narrower, it scrolls sideways (bar-least.ts).
  const frame = useRef<HTMLDivElement>(null);
  useBarLeast(frame);
  // The budget fades in over the placeholder once, when the read it waited on finishes; never on a later page change.
  // A read that finishes just after the placeholder appeared waits a moment under it (useReadingHold), so it never flashes.
  const held = useReadingHold(view.loaded);
  const settled = view.loaded && !held;
  const [read, setRead] = useState(settled);
  if (!settled && read) setRead(false);
  let page: React.ReactNode;
  // A browser that lost its storage asks which of the budget's devices it is; nothing loads until it is answered.
  if (!settled)
    page =
      view.status.problem?.kind === 'choose-device' ? (
        <ChooseDevice devices={view.status.problem.devices} budget={open} />
      ) : (
        <Reading idle={idle} onSwitch={onSwitch} page={route.page} problem={view.status.problem} />
      );
  else if (route.page === 'accounts')
    page = (
      <AccountPage
        key={hrefOf(route)}
        accountId={route.accountId}
        search={route.search}
        months={route.months}
        txn={route.txn}
        loanChart={LoanChart}
        scheduleEditor={ScheduleEditor}
      />
    );
  else if (route.page === 'budget') page = <BudgetPage />;
  else if (route.page === 'schedules') page = <SchedulesPage />;
  else if (route.page === 'payees') page = <PayeesPage />;
  else page = <ReportsPage />;
  const titlebar = <Titlebar route={route} budget={{ onSwitch, onOpen, onImport, onNew }} />;
  const sidebar = (
    <div className="dd-side-wrap" data-folded={folded || undefined}>
      <div className="dd-side-slide">
        {!own && <SidebarToggle folded={folded} corner />}
        <Sidebar route={route} attention={attention} onSignOut={onSignOut} />
        {!folded && <SidebarEdge onWidth={resize} onFold={() => fold(true)} onReset={() => resize(null)} />}
      </div>
    </div>
  );
  const content = (
    // The class goes once the fade has played: on Budget it fades rows, which a month step draws anew, so left on it
    // would fade them again at every step.
    <Stack
      ref={area}
      data-dd-page=""
      className={settled && !read ? 'dd-arrive' : undefined}
      onAnimationEnd={(e) => e.animationName === 'dd-arrive' && setRead(true)}
      style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' }}
    >
      {/* A page read less often loads its code when first opened: the frame stays, the page area blank meanwhile. */}
      <Suspense fallback={null}>{page}</Suspense>
    </Stack>
  );
  return (
    // In the installed window the title bar runs the window's width above the sidebar, so Back and Forward at its start
    // never move (PageNav.tsx), and it clears the window's own controls. In a tab, which has the browser's Back and
    // Forward instead, the sidebar runs the window's height and the title bar sits beside it, over the page alone.
    <Stack
      ref={shell}
      data-frame={own ? 'window' : 'tab'}
      style={{
        height: '100%',
        flexDirection: own ? 'column' : 'row',
        backgroundColor: 'var(--d-page)',
        color: 'var(--d-text)',
        ...(sideWidth ? ({ '--dd-side-width': `${sideWidth}px` } as React.CSSProperties) : {}),
      }}
    >
      {own ? (
        <Stack className="dd-frame-scroll">
          <Stack ref={frame} className="dd-frame">
            {titlebar}
            <Stack style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>
              {sidebar}
              {content}
            </Stack>
          </Stack>
        </Stack>
      ) : (
        <>
          {sidebar}
          {/* Beside the pinned sidebar: the frame, never narrower than its title bar needs (bar-least.ts); in a narrower
              window it scrolls sideways as a whole, title bar and page together. */}
          <Stack className="dd-frame-scroll">
            <Stack ref={frame} className="dd-frame">
              {titlebar}
              <Stack style={{ flex: 1, minHeight: 0, flexDirection: 'row' }}>{content}</Stack>
            </Stack>
          </Stack>
        </>
      )}
      {/* Over the page it was opened from, which stays as it was. */}
      {settings && settled && (
        <Suspense fallback={null}>
          <SettingsWindow
            section={settings.section}
            onSection={(section) => replaceRoute({ page: 'settings', section })}
            onClose={closeSettings}
          />
        </Suspense>
      )}
      <Notifications onSwitch={onSwitch} />
      <ViewOffer />
      {route.page === 'budget' && view.loaded && <ImportTour key={open.path} />}
    </Stack>
  );
}
