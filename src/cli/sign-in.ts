// Dropbox sign-in for the command line, the way other command lines sign in through a browser (Vercel's and Firebase's
// `login`: a one-time listener on 127.0.0.1 the browser comes back to). Dropbox allows only the site's own address back
// (dollarduty.org/), so the sign-in names this listener in its `state`, and the site sends the browser on to it
// (src/engine/prefs/site.ts cliSignInReturn). Nothing to copy or paste; the token stays in this computer's state file.
// The code alone is useless: trading it needs the PKCE verifier only this process holds.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { NodeHost } from '../adapters/node';
import { proxyHint } from './proxy';
import { RUN } from './setup';

/** Where Dropbox sends every sign-in back to (src/engine/prefs/site.ts SIGN_IN_RETURN on the site's HOST). */
export const SIGN_IN_RETURN_URL = 'https://dollarduty.org/';

/** What to say when the code could not be traded because no answer came: fetch throws a TypeError then. Null for any other failure. */
const unreachable = (e: unknown) =>
  e instanceof TypeError
    ? new Error(
        `Dropbox can’t be reached from here, so the sign-in could not finish.${proxyHint() || ' If this is an assistant’s sandbox, its network may block api.dropboxapi.com and content.dropboxapi.com: allow them, or run Dollar Duty on your own computer.'}`,
      )
    : null;

/** How long the listener waits for the person to allow Dollar Duty in the browser. */
const WAIT_MS = 5 * 60_000;

export interface BrowserSignIn {
  dropbox: NodeHost['dropbox'];
  appKey: string;
  /** Opens the page in the person's browser; the system's own opener by default. */
  open?: (url: string) => void;
  log?: (text: string) => void;
  waitMs?: number;
  /** The command signing in, which `--start` goes on when the browser turns out to be on another computer. */
  command?: 'setup' | 'sign-in';
}

/** Signs in through the browser; resolves once the token is kept, rejects when Dropbox refused or the wait ran out. */
export async function browserSignIn({
  dropbox,
  appKey,
  open = openInBrowser,
  log = console.log,
  waitMs = WAIT_MS,
  command = 'setup',
}: BrowserSignIn): Promise<void> {
  // For a computer browserIsElsewhere can't tell is remote: the page would come back to the wrong one, and never here.
  const elsewhere = `If the person's browser is on another computer, stop this and run, by itself: ${RUN} ${command} --start`;
  const nonce = randomBytes(24).toString('base64url');
  let settle: (r: { code: string } | { error: string }) => void = () => undefined;
  const returned = new Promise<{ code: string } | { error: string }>((resolve) => {
    settle = resolve;
  });
  let reply: (ok: boolean, text: string) => void = () => undefined;
  let state = '';
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/dropbox' || url.searchParams.get('state') !== state) {
      res.writeHead(404).end();
      return;
    }
    const code = url.searchParams.get('code');
    settle(
      code
        ? { code }
        : { error: url.searchParams.get('error_description') ?? url.searchParams.get('error') ?? 'no code' },
    );
    // The page waits for the token, so it can say whether signing in worked.
    reply = (ok, text) => {
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8' }).end(page(ok, text));
    };
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  state = `cli:${port}:${nonce}`;
  const timer = setTimeout(() => settle({ error: `timed out waiting for the browser. ${elsewhere}` }), waitMs);
  try {
    const { url, verifier } = await dropbox.beginSignIn(appKey, SIGN_IN_RETURN_URL, state);
    log(`Opening Dropbox in your browser to sign in. If it does not open, visit:\n\n  ${url}\n\n${elsewhere}\n`);
    open(url);
    const result = await returned;
    if ('error' in result) {
      reply(false, `Dropbox did not sign in: ${result.error}.`);
      throw new Error(`Dropbox sign-in failed: ${result.error}`);
    }
    try {
      await dropbox.finishSignIn({ code: result.code, verifier, appKey, redirectUri: SIGN_IN_RETURN_URL });
    } catch (e) {
      reply(false, 'Dropbox did not sign in. Run the sign-in again.');
      throw unreachable(e) ?? e;
    }
    reply(true, 'Dollar Duty is signed in to Dropbox. You can close this tab and go back to your assistant.');
  } finally {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections?.();
  }
}

/**
 * Whether the person's browser is likely on another computer: over SSH, or on a Linux with no screen, as cloud
 * assistants' sandboxes are. The browser sign-in can't come back here then, so the person carries a code instead.
 */
export function browserIsElsewhere(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (env.SSH_CONNECTION || env.SSH_TTY) return true;
  // WSL opens pages in Windows, and its 127.0.0.1 is reached from there.
  return platform === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY && !env.WSL_DISTRO_NAME;
}

/** A sign-in begun by one command and finished by another, kept beside the state file: the verifier trades the code. */
interface Begun {
  verifier: string;
  appKey: string;
}
const begunFile = (state: string) => join(dirname(resolve(state)), 'sign-in.json');

/** `sign-in --start`: the page to open. Whoever runs this may stop here and wait for the person's code. */
export async function startSignIn({
  dropbox,
  appKey,
  state,
}: {
  dropbox: NodeHost['dropbox'];
  appKey: string;
  state: string;
}): Promise<string> {
  const { url, verifier } = await dropbox.beginSignIn(appKey);
  const file = begunFile(state);
  mkdirSync(dirname(file), { recursive: true });
  // Made anew, so it is never left readable by others by an older file's mode.
  rmSync(file, { force: true });
  writeFileSync(file, JSON.stringify({ verifier, appKey } satisfies Begun), { mode: 0o600 });
  return url;
}

/** `sign-in --finish <code>`: trades the code for the token. A code Dropbox refuses leaves the sign-in begun, to try again. */
export async function finishSignIn({
  dropbox,
  code,
  state,
}: {
  dropbox: NodeHost['dropbox'];
  code: string;
  state: string;
}): Promise<void> {
  const file = begunFile(state);
  if (!existsSync(file))
    throw new Error(
      'No sign-in has been started here. Run sign-in --start first, and use the code from the page it gives.',
    );
  let begun: Partial<Begun>;
  try {
    begun = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    begun = {};
  }
  if (!begun.verifier || !begun.appKey)
    throw new Error('The sign-in that was started can’t be read. Run sign-in --start again.');
  try {
    await dropbox.finishSignIn({ code: code.trim(), verifier: begun.verifier, appKey: begun.appKey });
  } catch (e) {
    const offline = unreachable(e);
    if (offline)
      throw new Error(
        `${offline.message}\nThe code should still work for a few minutes: once that is fixed, run this same command again before starting over.`,
      );
    throw new Error(
      `${e instanceof Error ? e.message : String(e)}\nCheck the code was copied whole. A code works once, for a few minutes, and only with the last --start: if it is right, run the --start command again for a new one.`,
    );
  }
  rmSync(file, { force: true });
}

function page(ok: boolean, text: string): string {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Dollar Duty</title><body style="font:17px/1.5 -apple-system,system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem;color-scheme:light dark${ok ? '' : ';font-weight:600'}"><p>${text}</p></body>`;
}

/** The system's own way to open a page: open on a Mac, start on Windows, xdg-open elsewhere. */
export function openInBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
        : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args as string[], { stdio: 'ignore', detached: true });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // The address is printed too, for the person to open by hand.
  }
}
