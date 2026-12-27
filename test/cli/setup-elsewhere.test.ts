// `duty setup` when the person's browser is on another computer, as with an assistant in the cloud: it prints a page to
// open anywhere and ends, and a second run finishes everything with the code Dropbox shows.
import { existsSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli/main';
import { browserIsElsewhere } from '../../src/cli/sign-in';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function setUp() {
  const home = mkdtempSync(join(tmpdir(), 'dollar-duty-elsewhere-'));
  mkdirSync(join(home, '.claude'));
  // Setup writes the skill into the home folder: never the real one.
  vi.stubEnv('HOME', home);
  const run = async (...args: string[]) => {
    const lines: string[] = [];
    await runCli([...args, '--state', join(home, 'duty', 'state.json'), '--app-key', 'app'], {
      out: (t) => lines.push(t),
    });
    return lines.join('\n');
  };
  const dropbox = async (to: string) => {
    if (String(to).endsWith('/oauth2/token'))
      return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 14400 }));
    if (String(to).endsWith('/get_current_account'))
      return new Response(JSON.stringify({ email: 'someone@example.com' }));
    return new Response(JSON.stringify({ entries: [], matches: [], cursor: '', has_more: false }));
  };
  return { run, dropbox, skill: join(home, '.claude', 'skills', 'dollar-duty', 'SKILL.md') };
}

it('setup --start prints the page and ends; setup --finish signs in and does the rest', async () => {
  const { run, dropbox, skill } = setUp();
  const started = await run('setup', '--start');
  const url = new URL(started.match(/https:\/\/www\.dropbox\.com\S+/)?.[0] ?? '');
  // No address to come back to: Dropbox shows the code.
  expect(url.searchParams.has('redirect_uri')).toBe(false);
  expect(started).toContain('setup --finish <code>');
  expect(existsSync(skill)).toBe(false);

  vi.stubGlobal('fetch', dropbox);
  const finished = await run('setup', '--finish', 'CODE');
  expect(finished).toContain('Signed in to Dropbox as someone@example.com');
  expect(finished).toContain('No budgets yet');
  expect(existsSync(skill)).toBe(true);
  // Run again, it finds the sign-in done.
  expect(await run('setup', '--finish', 'CODE')).toContain('Signed in to Dropbox as someone@example.com');
});

it('setup takes the code way by itself over SSH, never waiting for a browser here', async () => {
  const { run } = setUp();
  vi.stubEnv('SSH_CONNECTION', '10.0.0.2 50000 10.0.0.1 22');
  expect(await run('setup')).toContain('setup --finish <code>');
});

it('says so when Dropbox can’t be reached, rather than blaming the code', async () => {
  const { run } = setUp();
  await run('setup', '--start');
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('fetch failed');
  });
  await expect(run('setup', '--finish', 'CODE')).rejects.toThrow(/can’t be reached/);
});

it('knows a computer with no screen from one with a browser', () => {
  expect(browserIsElsewhere({}, 'linux')).toBe(true);
  expect(browserIsElsewhere({ SSH_TTY: '/dev/pts/0' }, 'darwin')).toBe(true);
  expect(browserIsElsewhere({ DISPLAY: ':0' }, 'linux')).toBe(false);
  expect(browserIsElsewhere({ WSL_DISTRO_NAME: 'Ubuntu' }, 'linux')).toBe(false);
  expect(browserIsElsewhere({}, 'darwin')).toBe(false);
  expect(browserIsElsewhere({}, 'win32')).toBe(false);
});
