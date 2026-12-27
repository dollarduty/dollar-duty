import { type JSX, useEffect, useState } from 'react';
import type { Budgets, OpenBudget, Problem } from '../../engine/budget/session';
import type { Device } from '../../engine/prefs/device';
import {
  BudgetProvider,
  createUiMemory,
  DeviceProvider,
  OpenBudgetProvider,
  ReportProvider,
  UiMemoryProvider,
  useAccountEmail,
  useBudget,
  useDevice,
} from '../context';
import { usePaintHideAmounts } from '../context/hide-amounts';
import { StartingScreen, starterFor } from '../sheets/pickers/budget-picker';
import { starterOf } from '../../engine/prefs/starter';
import { listingWords, problemWords } from '../../engine/words/problem';
import { Connect } from './connect';
import { EarlierWarning } from './earlier';
import { ErrorBanner } from './error-banner';
import { Main } from './screen';
import { useLaunch } from './launch/use-launch';
import { ViewOfferBar } from './view-offer-bar';
import { ReportLink } from '../sheets/settings/report-problem';
import type { Place } from '../../engine/prefs/place';

/**
 * The open budget, redrawn whenever this phone's budgets change (a change, a sync, another budget opened). The screens
 * read its view when they draw, so the view is the one the open budget makes now.
 */
function useWatchedOpenBudget(budgets: Budgets): OpenBudget {
  const [, redraw] = useState(0);
  useEffect(() => {
    const stop = budgets.watch(() => redraw((n) => n + 1));
    // The budgets start loading when the page does, so the open one may have changed before this listener was there.
    redraw((n) => n + 1);
    return stop;
  }, [budgets]);
  return budgets.opened();
}

/**
 * The app: the budgets and the device it is given, shared with every screen, with what the screens remember for the
 * session. Everything the screens need from the phone comes through them. Only the entry draws it, once.
 */
export function App({ budgets, device, arrival = null }: { budgets: Budgets; device: Device; arrival?: Place | null }) {
  // `arrival`: where the desktop view was, when the person came from it (engine/prefs/place.ts), for the first budget.
  const [memory] = useState(() => Object.assign(createUiMemory(), { arrival }));
  return (
    <DeviceProvider value={device}>
      <UiMemoryProvider value={memory}>
        <BudgetProvider value={budgets}>
          <ReportProvider value={ReportLink}>
            <Open />
          </ReportProvider>
        </BudgetProvider>
      </UiMemoryProvider>
    </DeviceProvider>
  );
}

function Open() {
  usePaintHideAmounts();
  const budgets = useBudget();
  const { account, settings } = useDevice();
  const open = useWatchedOpenBudget(budgets);
  const view = open.view();
  const email = useAccountEmail();
  const signedIn = account.signedIn();
  const endedByDropbox = !signedIn && account.accessEnded();
  // What the last sign-in step failed with, shown on the connect screen; closed until the banner's message changes.
  const [failure, setFailure] = useState('');
  const [bannerClosed, setBannerClosed] = useState('');
  // Redraws when the account changes outside the budget, which the budget's view does not report.
  const [, setRedraws] = useState(0);

  // A sign-in Dropbox has just sent the person back from: finish it, then read the budget folder.
  useEffect(() => {
    account.finishSignIn().then(
      (done) => {
        // Signed in: a device that gets the desktop never reaches here, src/main.tsx hands its sign-in on to /budget.
        if (done) void open.sync();
        setRedraws((n) => n + 1);
      },
      (e) => setFailure(String((e as Error)?.message ?? e)),
    );
  }, []);

  // Nothing open: the budget edited last opens (Budgets.start). With none in the YNAB folder, someone who came from the
  // landing page's "Open or create a budget" gets the starter budget; for anyone else nothing is written, and the starting
  // screen offers Import, New Budget, another folder and the demo.
  const [startProblem, setStartProblem] = useState<Problem | null>(null);
  const [starts, setStarts] = useState(0);
  const needsStart = signedIn && !view.path;
  // A budget is open, so an ask for one is answered (engine/prefs/starter.ts).
  useEffect(() => {
    if (view.path) starterOf(settings).answered();
  }, [settings, view.path]);
  useEffect(() => {
    if (!needsStart) return;
    let live = true;
    setStartProblem(null);
    void budgets.start(starterFor(settings)).then((problem) => {
      if (live) setStartProblem(problem);
    });
    return () => {
      live = false;
    };
  }, [needsStart, starts]);

  const signIn = (appKey: string) =>
    void account.signIn(appKey).catch((e) => setFailure(String((e as Error)?.message ?? e)));
  // Leaves Dropbox, drops what waits on this phone for the budget, then everything else the app kept in this browser.
  const signOut = () => {
    account.signOut();
    budgets.forget();
    void account.forgetBrowser().then(() => setRedraws((n) => n + 1));
  };

  const noBudget = startProblem?.kind === 'no-budget';
  const startAgain = () => setStarts((n) => n + 1);
  const launch = useLaunch({
    view,
    settings,
    signedIn,
    startProblem,
    retry: () => (view.path ? void open.sync() : startAgain()),
  });
  const [offlineClosed, setOfflineClosed] = useState(false);
  const offline = launch.offline && !offlineClosed ? { close: () => setOfflineClosed(true) } : null;

  let screen: JSX.Element;
  if (!signedIn) screen = <Connect onSignIn={signIn} />;
  else if (!view.path)
    screen = (
      <StartingScreen
        problem={noBudget ? '' : listingWords(startProblem)}
        empty={noBudget}
        email={email}
        onRetry={startAgain}
        onSignOut={signOut}
      />
    );
  else
    screen = (
      <OpenBudgetProvider value={open}>
        <Main key={view.path} view={view} open={open} onSignOut={signOut} offline={offline} />
      </OpenBudgetProvider>
    );

  const banner = failure || (view.status.kind === 'error' && !endedByDropbox ? problemWords(view.status.problem) : '');
  useEffect(() => {
    setBannerClosed('');
  }, [banner]);
  return (
    <div className={signedIn ? 'app' : 'app app-landing'} inert={launch.covering}>
      {!signedIn && banner && bannerClosed !== banner && (
        <ErrorBanner onDismiss={() => setBannerClosed(banner)}>{banner}</ErrorBanner>
      )}
      {screen}
      {signedIn && <ViewOfferBar />}
      {view.earlierChanges > 0 && <EarlierWarning count={view.earlierChanges} onDiscard={budgets.discardEarlier} />}
      {launch.screen}
    </div>
  );
}
