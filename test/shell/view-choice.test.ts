// Which view a device gets. Both views share one origin. The inline script in index.html runs
// before the app loads: it repeats the rule in src/engine/prefs/view.ts, and this runs both over every override,
// pointer, screen and window and fails if they disagree. It links the view's own manifest, and moves a bare page to the
// view's own: a signed-in computer from / to /budget, a computer from the phone's demo to the desktop's. Links with a
// query or a hash are never moved. The dev server serves the script too, as it serves both views.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDropbox, TOKEN_KEY } from '../../src/adapters/dropbox';
import {
  DESKTOP_MIN_SCREEN,
  DESKTOP_MIN_WINDOW,
  offeredView,
  type Screen,
  VIEW_KEY,
  viewFor,
} from '../../src/engine/prefs/view';
import { fillFirstPaint, firstPaintValues } from '../../build/first-paint';

const RAW = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');

function viewScript(html: string): string | null {
  return /<script data-choose-view>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? null;
}

const COMPUTER: Screen = { finePointer: true, width: 1440, window: 1440 };
const PHONE: Screen = { finePointer: false, width: 390, window: 390 };
const SIGNED_IN = '{"refreshToken":"r"}';

/** What the inline script does on a page at `url` on this device, with `token` kept as Dropbox's (false: none): where it sends the page (null: it stays), and the manifest it links. */
function run(
  url: string,
  saved: string | null,
  s: Screen,
  token: string | false = SIGNED_IN,
): { sent: string | null; manifest: string | null } {
  const at = new URL(url);
  let sent: string | null = null;
  let manifest: string | null = null;
  vi.stubGlobal('location', {
    hostname: at.hostname,
    search: at.search,
    hash: at.hash,
    pathname: at.pathname,
    replace: (to: string) => {
      sent = new URL(to, at).href;
    },
  });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (k === VIEW_KEY ? saved : k === TOKEN_KEY && token !== false ? token : null),
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(pointer: fine)' && s.finePointer }));
  vi.stubGlobal('screen', { width: s.width });
  vi.stubGlobal('innerWidth', s.window);
  vi.stubGlobal('document', {
    createElement: () => ({}),
    head: {
      appendChild: (link: { rel: string; href: string }) => {
        if (link.rel === 'manifest') manifest = link.href;
      },
    },
  });
  new Function(viewScript(fillFirstPaint(RAW)) ?? '')();
  return { sent, manifest };
}
const sentTo = (url: string, saved: string | null, s: Screen, token: string | false = SIGNED_IN) =>
  run(url, saved, s, token).sent;

afterEach(() => vi.unstubAllGlobals());

describe('the view each device gets', () => {
  it('a Mac or PC with a wide screen and window: the desktop; a phone, a touch iPad, a narrow screen or window: the phone', () => {
    expect(viewFor(null, COMPUTER)).toBe('desktop');
    expect(viewFor(null, { finePointer: true, width: DESKTOP_MIN_SCREEN, window: DESKTOP_MIN_WINDOW })).toBe('desktop');
    expect(viewFor(null, { finePointer: true, width: DESKTOP_MIN_SCREEN - 1, window: 1000 })).toBe('phone');
    expect(viewFor(null, { finePointer: true, width: 1440, window: DESKTOP_MIN_WINDOW - 1 })).toBe('phone'); // a window squeezed to a phone's width
    expect(viewFor(null, { finePointer: false, width: 1366, window: 1366 })).toBe('phone'); // a wide iPad
    expect(viewFor(null, PHONE)).toBe('phone');
  });

  it('uses Actual’s line for a narrow window, 512px', () => {
    expect(DESKTOP_MIN_WINDOW).toBe(512);
  });

  it('the device’s own choice wins either way', () => {
    expect(viewFor('phone', COMPUTER)).toBe('phone');
    expect(viewFor('desktop', PHONE)).toBe('desktop');
    expect(viewFor('desktop', { ...COMPUTER, window: 300 })).toBe('desktop');
    expect(viewFor('something else', COMPUTER)).toBe('desktop');
  });

  it('index.html’s script sends a bare page exactly where the app’s rule says, and links that view’s manifest', () => {
    expect(viewScript(RAW)).not.toBeNull();
    for (const saved of [null, 'phone', 'desktop', 'junk']) {
      for (const finePointer of [false, true]) {
        for (const width of [390, 1023, 1024, 1440]) {
          for (const window of [390, 511, 512, 1440]) {
            const s = { finePointer, width, window };
            const desktop = viewFor(saved, s) === 'desktop';
            for (const page of ['https://dd.example/', 'https://dd.example/index.html', 'https://dollarduty.org/']) {
              const did = run(page, saved, s);
              const say = `${page} saved=${saved} ${JSON.stringify(s)}`;
              expect(did.sent, say).toBe(desktop ? `${new URL(page).origin}/budget` : null);
              expect(did.manifest, say).toBe(desktop ? '/desktop/manifest.webmanifest' : '/manifest.webmanifest');
            }
          }
        }
      }
    }
  });

  it('signed out, every device stays on the landing page at /, which links its view’s manifest', () => {
    for (const saved of [null, 'phone', 'desktop']) {
      for (const s of [COMPUTER, PHONE]) {
        const did = run('https://dollarduty.org/', saved, s, false);
        expect(did.sent, `saved=${saved}`).toBeNull();
        expect(did.manifest).toBe(
          viewFor(saved, s) === 'desktop' ? '/desktop/manifest.webmanifest' : '/manifest.webmanifest',
        );
      }
    }
  });

  it('the phone’s demo at /demo moves a device that gets the desktop to the desktop’s demo, signed in or not', () => {
    for (const token of [SIGNED_IN, false] as const) {
      expect(sentTo('https://dollarduty.org/demo', null, COMPUTER, token)).toBe('https://dollarduty.org/demo/budget');
      expect(sentTo('https://dollarduty.org/demo', 'desktop', PHONE, token)).toBe('https://dollarduty.org/demo/budget');
      expect(sentTo('https://dollarduty.org/demo', null, PHONE, token)).toBeNull();
      expect(sentTo('https://dollarduty.org/demo', 'phone', COMPUTER, token)).toBeNull();
      expect(sentTo('https://dollarduty.org/demo', null, { ...COMPUTER, window: 400 }, token)).toBeNull();
    }
  });

  it('signed in exactly when the app is, so the desktop never sends the page back: a token that does not read is signed out', () => {
    for (const [kept, want] of [
      [SIGNED_IN, true],
      ['null', false],
      ['', false],
      ['{broken', false],
    ] as const) {
      const tokens = new Map([[TOKEN_KEY, kept]]);
      expect(
        createDropbox({ getItem: (k) => tokens.get(k) ?? null, setItem: () => {}, removeItem: () => {} }).signedIn(),
        kept,
      ).toBe(want);
      expect(sentTo('https://dd.example/', null, COMPUTER, kept) !== null, kept).toBe(want);
    }
  });

  it('the script is filled with the Dropbox token’s key and the lines', () => {
    const script = viewScript(fillFirstPaint(RAW));
    expect(script).toContain(`'${TOKEN_KEY}'`);
    expect(script).toContain(`>= ${DESKTOP_MIN_WINDOW}`);
    expect(script).not.toMatch(/__[A-Z_]+__/);
  });

  it('a deep link is never moved: Dropbox’s sign-in return, the demo by its query, a hash, another page', () => {
    for (const url of [
      'https://dd.example/?code=abc&state=x',
      'https://dd.example/?demo',
      'https://dd.example/#x',
      'https://dd.example/demo?rows=10',
      'https://dollarduty.org/budget',
      'https://dollarduty.org/demo/budget',
      'https://dollarduty.org/accounts/A1',
    ]) {
      expect(sentTo(url, 'desktop', COMPUTER), url).toBeNull();
    }
  });

  it('the dev server, which serves both views, keeps it, so a signed-in desktop at localhost:5173/ goes on to /budget', () => {
    const transform = firstPaintValues().transformIndexHtml as (html: string, ctx: { server?: object }) => string;
    const served = transform(RAW, { server: {} });
    expect(viewScript(served)).toBe(viewScript(fillFirstPaint(RAW)));
  });
});

describe('the other view, offered when the window crosses the line', () => {
  it('offers a computer’s desktop page the phone once its window is narrower than 512px, and the phone page the desktop once it is wide again', () => {
    expect(offeredView('desktop', null, { ...COMPUTER, window: DESKTOP_MIN_WINDOW - 1 })).toBe('phone');
    expect(offeredView('desktop', null, COMPUTER)).toBeNull();
    expect(offeredView('phone', null, COMPUTER)).toBe('desktop');
    expect(offeredView('phone', null, { ...COMPUTER, window: 400 })).toBeNull();
  });

  it('never offers a phone or a touch iPad the desktop, whatever its window', () => {
    expect(offeredView('phone', null, PHONE)).toBeNull();
    expect(offeredView('phone', null, { finePointer: false, width: 1366, window: 1366 })).toBeNull();
  });

  it('offers nothing to a person who chose a view: their choice holds whatever the window does', () => {
    for (const saved of ['phone', 'desktop']) {
      for (const here of ['phone', 'desktop'] as const) {
        for (const s of [COMPUTER, PHONE, { ...COMPUTER, window: 300 }])
          expect(offeredView(here, saved, s), `${saved} ${here}`).toBeNull();
      }
    }
  });
});
