// @vitest-environment happy-dom
// The launch screen (src/ui/shell/launch): what it says for each state of the first sync, that it never holds the app
// back once that sync has answered, and what is on the page before the app loads.
import '../support/dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BudgetView, Problem, Status } from '../../src/engine/budget/session';
import { createSettings } from '../../src/engine/prefs';
import { goodbyeFor } from '../../src/ui/shell/launch/faces';
import {
  fitsLaunch,
  goodbyeOf,
  isOver,
  LAUNCH_SCREEN_ENABLED,
  type LaunchFacts,
  momentOf,
  READ_FOR,
  SLOW_AFTER,
} from '../../src/ui/shell/launch/launch-state';
import { useLaunch } from '../../src/ui/shell/launch/use-launch';
import { fillFirstPaint } from '../../build/first-paint';
import { act, render } from '../support/render';

const status = (over: Partial<Status>): Status =>
  ({ kind: 'syncing', problem: null, lastSync: null, ...over }) as Status;
const problem = (kind: string) => status({ kind: 'error', problem: { kind } as Problem });
const at = (over: Partial<LaunchFacts> & { loaded?: boolean; status?: Status }) =>
  momentOf({
    view: { loaded: over.loaded ?? true, status: over.status ?? status({}) },
    seen: true,
    ms: 800,
    tries: 0,
    ...over,
  });
const outline = { step: 'changes', done: 0, total: 3, outline: {} } as unknown as Status['progress'];

describe('what the launch screen shows', () => {
  it('holds until the sync answers, then says it is checking, then that it is slow', () => {
    expect([0, 800, SLOW_AFTER, 60_000].map((ms) => at({ ms }))).toEqual(['image', 'checking', 'slow', 'slow']);
  });
  it('is over as soon as the sync has answered, whatever it said', () => {
    expect(at({ ms: 0, status: status({ kind: 'ok' }) })).toBe('fresh');
    expect(at({ ms: 0, status: problem('offline') })).toBe('offline');
    for (const kind of [
      'transport',
      'still-waiting',
      'other-tab',
      'signed-out',
      'failed',
      'choose-device',
      'unreadable',
    ]) {
      expect(isOver(at({ ms: 0, status: problem(kind) })), kind).toBe(true);
    }
  });
  it('reads along on a first open, and goes when the categories are in or the app’s own card should take over', () => {
    expect(at({ loaded: false, seen: false })).toBe('reading');
    expect(at({ loaded: false, seen: false, status: status({ progress: outline }) })).toBe('names');
    expect(at({ loaded: false, seen: false, ms: READ_FOR })).toBe('aside');
  });
  it('offers to try again when a first open finds no Dropbox, and lets go after two tries', () => {
    expect([0, 1, 2].map((tries) => at({ loaded: false, seen: false, tries, status: problem('offline') }))).toEqual([
      'fails',
      'fails',
      'aside',
    ]);
    expect(at({ loaded: false, seen: false, status: problem('unreadable') })).toBe('aside');
  });
});

describe('how he goes', () => {
  it('does nothing after a quick sync and nods after most others; a surprise comes about once in 12, never twice the same running', () => {
    expect(goodbyeOf('fresh', 'image', 3)).toBe('slip');
    const all = Array.from({ length: 240 }, (_, open) => goodbyeFor(open));
    const surprises = all.filter((g) => g !== 'nod');
    expect(surprises).toHaveLength(20);
    expect(surprises.every((g, i) => g !== surprises[i - 1])).toBe(true);
  });
  it('is only relieved once the numbers are in, and never glad about being offline', () => {
    expect(goodbyeOf('fresh', 'slow', 3)).toBe('phew');
    for (let open = 0; open < 24; open++) expect(['shrug', 'gasp']).toContain(goodbyeOf('offline', 'slow', open));
  });
});

describe('the first frame', () => {
  it('is in the page before the app loads, only for a signed-in phone he fits', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    const served = fillFirstPaint(html, true);
    expect(served).not.toMatch(/__[A-Z_]+__|<!--launch-still-->/);
    const script = served.match(/<script data-launch-still>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const shows = (token: string | null, width: number, height: number, search = '') => {
      document.body.innerHTML = '<div id="launch-still" hidden></div>';
      new Function('localStorage', 'navigator', 'location', 'innerWidth', 'innerHeight', script)(
        { getItem: () => token },
        {},
        { search },
        width,
        height,
      );
      return !(document.getElementById('launch-still') as HTMLElement).hidden;
    };
    expect(shows('{"accessToken":"t"}', 393, 852)).toBe(true);
    expect(shows(null, 393, 852)).toBe(false);
    expect(shows('{"accessToken":"t"}', 393, 852, '?demo')).toBe(false);
    for (const [w, h] of [
      [375, 667],
      [320, 568],
      [440, 956],
      [852, 393],
      [1280, 800],
      [375, 560],
    ] as const)
      expect(shows('{}', w, h), `${w}×${h}`).toBe(fitsLaunch(w, h));
  });

  it('leaves its first-paint still out while the launch screen is off', () => {
    expect(LAUNCH_SCREEN_ENABLED).toBe(false);
    const served = fillFirstPaint(readFileSync(resolve(__dirname, '../../index.html'), 'utf8'));
    expect(served).not.toMatch(/__[A-Z_]+__|<!--launch-still-->/);
    expect(served).not.toContain('id="launch-still"');
    const script = served.match(/<script data-launch-still>([\s\S]*?)<\/script>/)?.[1] ?? '';
    document.body.innerHTML = '<div id="launch-still" hidden></div>';
    new Function('localStorage', 'navigator', 'location', 'innerWidth', 'innerHeight', script)(
      { getItem: () => '{"accessToken":"t"}' },
      {},
      { search: '' },
      393,
      852,
    );
    expect((document.getElementById('launch-still') as HTMLElement).hidden).toBe(true);
  });
});

describe('over the app', () => {
  let host: HTMLElement;
  let launch: ReturnType<typeof useLaunch>;
  const settings = () => {
    const items = new Map<string, string>();
    return createSettings(
      {
        getItem: (k) => items.get(k) ?? null,
        setItem: (k, v) => void items.set(k, v),
        removeItem: (k) => void items.delete(k),
      },
      { prefix: 'x.', defaultAppKey: '' },
    );
  };
  let kept = settings();
  const sync = vi.fn();
  function Probe({
    view,
    signedIn = true,
    startProblem = null,
    enabled = true,
  }: {
    view: BudgetView;
    signedIn?: boolean;
    startProblem?: Problem | null;
    enabled?: boolean;
  }) {
    launch = useLaunch({ view, settings: kept, signedIn, startProblem, retry: sync, enabled });
    return launch.screen;
  }
  const view = (loaded: boolean, s: Status, path = '/YNAB/a') => ({ path, loaded, status: s }) as BudgetView;
  const show = (v: BudgetView, signedIn = true, startProblem: Problem | null = null) =>
    act(() => render(createElement(Probe, { view: v, signedIn, startProblem }), host));
  const up = () => document.querySelector('.launch') !== null;
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.launch button')].find((b) => b.textContent === name);

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.stubGlobal('innerWidth', 393);
    vi.stubGlobal('innerHeight', 852);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    kept = settings();
    sync.mockClear();
    document.body.innerHTML = '<div id="launch-still"></div>';
    host = document.body.appendChild(document.createElement('div'));
  });
  afterEach(async () => {
    await act(() => render(null, host));
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('takes over from the page’s still, lets the app go when the sync is done, and never comes back', async () => {
    await show(view(true, status({})));
    expect(document.getElementById('launch-still')).toBeNull();
    expect([up(), launch.covering]).toEqual([true, true]);
    await show(view(true, status({ kind: 'ok' })));
    expect(launch.covering).toBe(false);
    await pass(1500);
    expect(up()).toBe(false);
    await show(view(true, status({}), '/YNAB/b'));
    expect(up()).toBe(false);
  });
  it('hands over the saved numbers when asked, but offers none it does not have', async () => {
    await show(view(false, status({})));
    await pass(SLOW_AFTER + 50);
    expect(button('Show saved numbers')).toBeUndefined();
    await show(view(true, status({})));
    await act(() => button('Show saved numbers')?.click());
    expect([launch.covering, launch.offline]).toEqual([false, false]);
  });
  it('says the launch was offline', async () => {
    await show(view(true, problem('offline')));
    expect([launch.covering, launch.offline]).toEqual([false, true]);
  });
  it('tries again on a first open with no Dropbox', async () => {
    await show(view(false, problem('offline')));
    await act(() => button('Try Again')?.click());
    expect(sync).toHaveBeenCalledTimes(1);
  });
  it('covers the search for a first budget, and stays for the one it finds', async () => {
    await show(view(false, status({ kind: 'idle' }), ''));
    await show(view(false, status({ kind: 'idle' }), ''), true, { kind: 'offline' } as Problem);
    expect(button('Try Again')).toBeDefined();
    await show(view(false, status({})));
    expect(launch.covering).toBe(true);
    await show(view(false, status({ progress: outline })));
    expect(launch.covering).toBe(false);
  });
  it('leaves an empty Dropbox to the screen that offers a budget', async () => {
    await show(view(false, status({ kind: 'idle' }), ''), true, { kind: 'no-budget' } as Problem);
    expect(launch.covering).toBe(false);
  });
  it('stays away signed out, on its side, and when the app opens to a new transaction', async () => {
    await show(view(true, status({}), ''), false);
    expect([up(), document.getElementById('launch-still')]).toEqual([false, null]);
    vi.stubGlobal('innerWidth', 852);
    vi.stubGlobal('innerHeight', 393);
    await show(view(true, status({})));
    expect([up(), launch.covering]).toEqual([false, false]);
    await act(() => render(null, host));
    vi.stubGlobal('innerWidth', 393);
    vi.stubGlobal('innerHeight', 852);
    kept.prefs.set({ openToEntry: true });
    await show(view(true, status({})));
    expect([up(), launch.covering]).toEqual([false, false]);
  });

  it('is off by default for now, clearing the still and keeping only the offline notice', async () => {
    function AppDefault({ currentView }: { currentView: BudgetView }) {
      launch = useLaunch({ view: currentView, settings: kept, signedIn: true, startProblem: null, retry: sync });
      return launch.screen;
    }
    await act(() => render(createElement(AppDefault, { currentView: view(true, status({})) }), host));
    expect([up(), launch.covering, document.getElementById('launch-still')]).toEqual([false, false, null]);
    await act(() =>
      render(
        createElement(AppDefault, {
          currentView: view(true, status({ kind: 'error', problem: { kind: 'offline' } as Problem })),
        }),
        host,
      ),
    );
    expect([up(), launch.covering, launch.offline]).toEqual([false, false, true]);
  });
});
