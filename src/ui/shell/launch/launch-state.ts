// What the launch screen shows, from the open budget alone: a rule with no screen in it, so every case is tested
// (test/shell/launch.test.ts). It covers the app only on a fresh launch, until the first sync has said how it went; no
// figure shows before that, unless the person asks for the saved ones.
import type { BudgetView } from '../../../engine/budget/session';
import { type Goodbye, goodbyeFor, type Mood, waitFor } from './faces';

/** The mascot launch screen is off for now; flip this on to bring it back. */
export const LAUNCH_SCREEN_ENABLED = false;

/** Up: he is on the screen. */
export type Up = 'image' | 'checking' | 'slow' | 'reading' | 'fails';
/** Over: he goes, and the app is the person's. */
export type Over = 'fresh' | 'saved' | 'offline' | 'names' | 'aside';
export type Moment = Up | Over;

/** A sync that ends before this shows no words at all, so they never flash by. */
export const WORDS_AFTER = 350;
/** From here the sync counts as slow: the words say so, and the saved numbers are offered. */
export const SLOW_AFTER = 1500;
/** A first read this long goes on in the app's own card, where Settings can be reached. */
export const READ_FOR = 20_000;

const OVER: ReadonlySet<Moment> = new Set<Moment>(['fresh', 'saved', 'offline', 'names', 'aside']);
export const isOver = (moment: Moment): moment is Over => OVER.has(moment);

export interface LaunchFacts {
  view: Pick<BudgetView, 'loaded' | 'status'>;
  /** This phone has shown this budget before, so its copy is being read; without one it is a first open. */
  seen: boolean;
  /** Since he came up, in ms. */
  ms: number;
  /** How often Try Again was pressed. */
  tries: number;
}

export function momentOf({ view: { loaded, status }, seen, ms, tries }: LaunchFacts): Moment {
  const { kind, problem } = status;
  if (loaded) {
    if (kind === 'ok') return 'fresh';
    if (problem?.kind === 'offline' || problem?.kind === 'transport') return 'offline';
    // Signed out, Dropbox full, another tab syncing: the app says what it is, over the saved numbers.
    if (problem || kind === 'error' || kind === 'waiting') return 'aside';
    return ms < WORDS_AFTER ? 'image' : ms < SLOW_AFTER ? 'checking' : 'slow';
  }
  if (problem?.kind === 'offline' || problem?.kind === 'transport') return tries < 2 ? 'fails' : 'aside';
  // A choice to make, a file that can't be read: the app has a screen for each.
  if (problem || kind === 'error') return 'aside';
  if (status.progress?.step === 'changes' && status.progress.outline) return 'names';
  if (ms < WORDS_AFTER) return 'image';
  if (ms >= READ_FOR) return 'aside';
  return seen && !status.progress ? (ms < SLOW_AFTER ? 'checking' : 'slow') : 'reading';
}

/** How he goes: the oftener a thing happens, the less he makes of it. `last` is what showed before, `open` which launch this is. */
export function goodbyeOf(over: Over, last: Up, open: number): Goodbye {
  if (over === 'names') return 'cheer';
  if (over === 'aside') return 'slip';
  if (over === 'saved') return 'nod';
  const everyday = goodbyeFor(open);
  if (over === 'offline') return everyday === 'nod' ? 'shrug' : 'gasp';
  if (last === 'image') return 'slip';
  return last === 'slow' ? 'phew' : last === 'checking' ? everyday : 'cheer';
}

/** How long he stays to say it, and then takes to go, in ms. The app can be used from the start of it. */
export const lengthOf = (goodbye: Goodbye): { stays: number; goes: number } =>
  goodbye === 'slip'
    ? { stays: 0, goes: 320 }
    : goodbye === 'nod' || goodbye === 'shrug'
      ? { stays: 260, goes: 380 }
      : { stays: 460, goes: 460 };

export const moodOf = (up: Up, open: number): Mood =>
  up === 'slow' ? waitFor(open) : up === 'reading' ? 'eager' : up === 'fails' ? 'hopeful' : 'watch';

/** The page he fits: a phone held upright, tall enough for the name, the words and him. index.html has the same rule, with these numbers. */
export const FITS = { widest: 500, tallPerWide: 1.27, plus: 140 };
export const fitsLaunch = (width: number, height: number) =>
  width <= FITS.widest && height >= width * FITS.tallPerWide + FITS.plus;
