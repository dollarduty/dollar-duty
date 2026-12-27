// The launch screen over a fresh launch, from the first draw until its first sync has said how it went. Once per page:
// coming back to an app still open, or opening another budget, never brings him up.
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { BudgetView, Problem } from '../../../engine/budget/session';
import type { Settings } from '../../../engine/prefs';
import { firstOpenWords, listingWords } from '../../../engine/words/problem';
import { lastSeenStore } from '../../context/last-seen';
import { installStatusBar } from '../../kit';
import { THEME_COLOR } from '../appearance';
import { useDark } from '../use-dark';
import { dropStill } from './drop-still';
import { PAINT } from './faces';
import {
  fitsLaunch,
  goodbyeOf,
  isOver,
  LAUNCH_SCREEN_ENABLED,
  lengthOf,
  momentOf,
  moodOf,
  type Over,
  READ_FOR,
  SLOW_AFTER,
  type Up,
  WORDS_AFTER,
} from './launch-state';
import { LaunchScreen } from './launch-screen';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface Launch {
  screen: ReactNode;
  /** The app under him can't be reached. */
  covering: boolean;
  /** The launch ended without Dropbox, so the numbers on the screen are saved ones. */
  offline: boolean;
}

export interface LaunchOf {
  view: BudgetView;
  settings: Settings;
  signedIn: boolean;
  /** With no budget open yet, why the search for one in Dropbox ended. */
  startProblem: Problem | null;
  /** Looks for a budget again, or syncs the open one. */
  retry: () => void;
  /** Show the mascot screen (off for now; tests turn it on). */
  enabled?: boolean;
}

export function useLaunch({
  view,
  settings,
  signedIn,
  startProblem,
  retry,
  enabled = LAUNCH_SCREEN_ENABLED,
}: LaunchOf): Launch {
  const opens = useMemo(() => settings.section('launch', { opens: 0 }), [settings]);
  // waiting: signed out. up: since when, on the page's clock. done: never again on this page.
  const [stage, setStage] = useState<
    { at: 'waiting' | 'done' } | { at: 'up'; since: number; path: string; seen: boolean; open: number }
  >(() => (enabled ? { at: 'waiting' } : { at: 'done' }));
  const [ended, setEnded] = useState<{ over: Over; last: Up } | null>(null);
  const [tries, setTries] = useState(0);
  const [, tick] = useState(0);
  const [dark] = useDark(settings);
  const theme = dark ? 'dark' : 'light';
  const last = useRef<Up>('image');

  // Whether he comes up is settled as the page opens signed in, before anything of it is painted.
  useLayoutEffect(() => {
    if (!enabled || stage.at !== 'waiting' || !signedIn) return;
    // Someone who opens straight to a new transaction wants the sheet, not him.
    if (!fitsLaunch(innerWidth, innerHeight) || settings.prefs.get().openToEntry) return setStage({ at: 'done' });
    const open = opens.get().opens;
    opens.set({ opens: open + 1 });
    setStage({
      at: 'up',
      since: performance.now(),
      path: view.path,
      seen: view.path !== '' && lastSeenStore(settings).budget(view.path) !== null,
      open,
    });
  }, [enabled, stage, signedIn, view.path, settings, opens]);
  // Drawn: the page's still goes in the same frame. Signed out, it goes too.
  useLayoutEffect(dropStill, [stage]);
  // With the screen off, an open without Dropbox still says the numbers are the saved ones.
  useEffect(() => {
    if (enabled || ended || !signedIn || !view.path) return;
    const kind = view.status.problem?.kind;
    if (kind === 'offline' || kind === 'transport') setEnded({ over: 'offline', last: 'image' });
  }, [enabled, ended, signedIn, view.path, view.status.problem]);

  const up = stage.at === 'up' ? stage : null;
  useEffect(() => {
    if (!up) return;
    const passed = performance.now() - up.since;
    const timers = [WORDS_AFTER, SLOW_AFTER, READ_FOR].map((ms) =>
      setTimeout(() => tick((n) => n + 1), Math.max(0, ms - passed) + 5),
    );
    return () => timers.forEach(clearTimeout);
  }, [up]);

  // No budget yet: he covers the search for one as the start of its first read. The one it finds is the one he waits for.
  const facts = view.path
    ? view
    : {
        loaded: false,
        status: {
          ...view.status,
          kind: startProblem ? ('error' as const) : ('syncing' as const),
          problem: startProblem,
        },
      };
  const other = up !== null && up.path !== '' && view.path !== up.path;
  const end = (over: Over) => setEnded({ over, last: last.current });
  const moment =
    up && !ended
      ? !other
        ? momentOf({ view: facts, seen: up.seen, ms: performance.now() - up.since, tries })
        : 'aside'
      : null;
  const over = moment && isOver(moment) ? moment : null;
  if (moment && !isOver(moment)) last.current = moment;
  useLayoutEffect(() => {
    if (over) end(over);
  }, [over]);

  // Turned on its side, or a window made wide: he no longer fits.
  useEffect(() => {
    if (!up) return;
    const check = () => fitsLaunch(innerWidth, innerHeight) || setStage({ at: 'done' });
    addEventListener('resize', check);
    return () => removeEventListener('resize', check);
  }, [up]);

  const still = up !== null && reduced();
  const goodbye = up && ended ? goodbyeOf(ended.over, ended.last, up.open) : null;
  const length = goodbye ? lengthOf(goodbye) : null;
  const gone = length ? (still ? 220 : length.stays + length.goes + 40) : null;
  useEffect(() => {
    if (gone === null) return;
    const timer = setTimeout(() => setStage({ at: 'done' }), gone);
    return () => clearTimeout(timer);
  }, [gone]);

  // iOS draws the status bar in a colour of its own: his paper while he is up.
  const covering = up !== null && ended === null && over === null;
  useLayoutEffect(() => {
    if (!covering) return;
    const bar = installStatusBar();
    bar.set(PAINT[theme].paper);
    return () => bar.set(THEME_COLOR[theme]);
  }, [covering, theme]);

  // On a first open there are no changes of the person's to reassure them about, as a dropped connection's words do elsewhere.
  const failed = view.path ? view.status.problem : startProblem;
  const cantReach =
    failed?.kind === 'transport'
      ? 'Can’t reach Dropbox. Try again in a moment.'
      : view.path
        ? firstOpenWords(failed)
        : listingWords(failed);
  const shown = ended?.last ?? last.current;
  const words: Partial<Record<Up, { said: string; more?: string }>> = {
    checking: { said: 'Checking for changes…' },
    slow: { said: 'Still checking with Dropbox…' },
    reading: {
      said: view.status.progress ? 'Reading your budget…' : 'Reaching Dropbox…',
      more: 'Only the first time takes this long.',
    },
    fails: { said: cantReach },
  };
  return {
    covering,
    offline: ended?.over === 'offline',
    screen:
      up &&
      createPortal(
        <LaunchScreen
          up={shown}
          leaving={goodbye && length ? { goodbye, ...length } : null}
          mood={goodbye ?? moodOf(shown, up.open)}
          words={goodbye ? null : (words[shown] ?? null)}
          open={up.open}
          theme={theme}
          still={still}
          onSaved={view.loaded ? () => end('saved') : undefined}
          onRetry={() => {
            setTries((n) => n + 1);
            retry();
          }}
        />,
        document.body,
      ),
  };
}
