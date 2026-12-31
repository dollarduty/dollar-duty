// Folder mode: `setup --folder` finds or takes a budget folder, remembers it for later commands, and a sign-in forgets it.
// Every run has a home folder, a state file and budgets of its own under a temporary folder; Dropbox is the fake.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_KEY } from '../../src/adapters/dropbox';
import { runCli } from '../../src/cli/main';
import { skillText } from '../../src/cli/setup';
import { FAKE_TOKEN, fakeDropbox } from '../support/fake-dropbox';

const TWO = 'Two~D293CE43.ynab4';
const BUDGET = `/YNAB/${TWO}`;
const SAVED = /Saved to the folder .+\. An app that syncs it uploads it/;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setUp() {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-folder-'));
  const home = join(work, 'home');
  mkdirSync(join(home, '.claude'), { recursive: true });
  // Setup writes the skill into the home folder and reads the Dropbox app's info.json there: never the real one.
  vi.stubEnv('HOME', home);
  vi.stubEnv('APPDATA', join(home, 'AppData'));
  vi.stubEnv('LOCALAPPDATA', join(home, 'LocalAppData'));
  const state = join(work, 'duty', 'state.json');
  const settingsFile = join(work, 'duty', 'settings.json');
  /** A folder that contains YNAB/, with the sample budget under each name asked for. */
  const folder = (name: string, budgets: string[] = [TWO]) => {
    const root = join(work, name);
    mkdirSync(join(root, 'YNAB'), { recursive: true });
    for (const budget of budgets)
      cpSync(join(__dirname, '..', 'fixtures', TWO), join(root, 'YNAB', budget), { recursive: true });
    return root;
  };
  const said: string[] = [];
  const warned: string[] = [];
  const run = async (...args: string[]) => {
    said.length = 0;
    await runCli([...args, '--state', state, '--app-key', 'app'], {
      out: (text) => said.push(text),
      warn: (text) => warned.push(text),
    });
    return said.join('\n');
  };
  const settings = () => JSON.parse(readFileSync(settingsFile, 'utf8')) as { budget?: string; folder?: string };
  const dropboxInfo = (accounts: Record<string, string>) => {
    mkdirSync(join(home, '.dropbox'), { recursive: true });
    writeFileSync(
      join(home, '.dropbox', 'info.json'),
      JSON.stringify(Object.fromEntries(Object.entries(accounts).map(([a, path]) => [a, { path }]))),
    );
  };
  /** Signs in by a code against the fake Dropbox holding `root`. */
  const signIn = async (root: string) => {
    const fake = fakeDropbox(root);
    vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
      if (String(to).endsWith('/oauth2/token'))
        return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 14400 }));
      if (String(to).endsWith('/get_current_account'))
        return new Response(JSON.stringify({ email: 'someone@example.com' }));
      return fake.fetch(to, init);
    });
    await run('sign-in', '--start');
    return run('sign-in', '--finish', 'CODE');
  };
  return { work, home, state, settingsFile, folder, run, settings, dropboxInfo, signIn, warned };
}

describe('setup --folder', () => {
  it('takes a folder and later commands use it without the flag', async () => {
    const { folder, run, settings } = setUp();
    const root = folder('sync');
    const out = await run('setup', '--folder', root);
    expect(out).toContain(`Commands now use the budget folder ${root}`);
    expect(out).toContain('finish syncing');
    expect(settings()).toEqual({ folder: root, budget: BUDGET });
    expect(await run('accounts')).toContain('Wallet');
  });

  it('with no value finds the Dropbox app’s folder, the account that has a YNAB folder', async () => {
    const { work, folder, run, settings, dropboxInfo } = setUp();
    mkdirSync(join(work, 'personal'));
    const business = folder('business');
    dropboxInfo({ personal: join(work, 'personal'), business });
    const out = await run('setup', '--folder');
    expect(out).toContain(`Found your business Dropbox folder: ${business}`);
    expect(settings().folder).toBe(business);
  });

  it('prefers the personal account when both have a YNAB folder', async () => {
    const { folder, run, dropboxInfo } = setUp();
    const personal = folder('personal');
    dropboxInfo({ business: folder('business'), personal });
    expect(await run('setup', '--folder')).toContain(`Found your personal Dropbox folder: ${personal}`);
  });

  it('with no value and no Dropbox app says to give the folder', async () => {
    const { run } = setUp();
    await expect(run('setup', '--folder')).rejects.toThrow(/setup --folder <dir>/);
  });

  it('reads info.json where Windows keeps it', async () => {
    const { work, folder } = setUp();
    const root = folder('win');
    mkdirSync(join(work, 'local', 'Dropbox'), { recursive: true });
    writeFileSync(join(work, 'local', 'Dropbox', 'info.json'), JSON.stringify({ personal: { path: root } }));
    const env = { APPDATA: join(work, 'roaming'), LOCALAPPDATA: join(work, 'local') };
    const { dropboxFolder } = await import('../../src/cli/folder');
    expect(dropboxFolder(env, 'win32', work)).toEqual({ account: 'personal', folder: root });
  });

  it('keeps the value needed on other commands, and refuses an empty one', async () => {
    const { run } = setUp();
    await expect(run('accounts', '--folder')).rejects.toThrow(/--folder needs a value/);
    await expect(run('accounts', '--folder', '--json')).rejects.toThrow(/--folder needs a value/);
    await expect(run('setup', '--folder=')).rejects.toThrow(/--folder needs a value/);
  });

  it.each([
    ['the YNAB folder', ['YNAB']],
    ['a budget in it', ['YNAB', TWO]],
  ])('given %s, uses the folder that contains YNAB, and says so', async (_name, inside) => {
    const { folder, run, settings } = setUp();
    const root = folder('sync');
    expect(await run('setup', '--folder', join(root, ...inside))).toContain(`Using ${root}, the folder that contains`);
    expect(settings().folder).toBe(root);
  });

  it('keeps that note out of another command’s output', async () => {
    const { folder, run, warned } = setUp();
    const root = folder('sync');
    const out = await run('accounts', '--folder', join(root, 'YNAB'), '--json');
    expect(JSON.parse(out).accounts).toHaveLength(3);
    expect(warned.join()).toContain(`Using ${root}`);
  });

  it('fails on a folder that is not there, and never makes it', async () => {
    const { work, run, settingsFile } = setUp();
    const missing = join(work, 'missing');
    await expect(run('setup', '--folder', missing)).rejects.toThrow(/There is no folder at/);
    await expect(run('create-budget', 'New', '--folder', missing)).rejects.toThrow(/There is no folder at/);
    expect(existsSync(missing)).toBe(false);
    expect(existsSync(settingsFile)).toBe(false);
  });
});

describe('a remembered folder', () => {
  it('gives way to --folder for one command, which changes neither it nor the budget picked in it', async () => {
    const { folder, run, settings } = setUp();
    const root = folder('sync');
    const other = folder('other', ['Other~D293CE43.ynab4']);
    await run('setup', '--folder', root);
    expect(await run('budgets', '--folder', other)).toContain('Other');
    expect(await run('use', 'Other', '--folder', other)).toContain(`commands still use ${root}`);
    expect(settings()).toEqual({ folder: root, budget: BUDGET });
  });

  it('leaves a one-command folder to its own budgets when the one picked isn’t among them', async () => {
    const { folder, run } = setUp();
    await run('setup', '--folder', folder('sync'));
    expect(await run('accounts', '--folder', folder('one', ['Other~D293CE43.ynab4']))).toContain('Wallet');
    const two = folder('two', ['Other~D293CE43.ynab4', 'Third~D293CE43.ynab4']);
    await expect(run('accounts', '--folder', two)).rejects.toThrow(/Pick one: add --budget/);
  });

  it('is kept when the budget changes, and keeps the budget when it is set again', async () => {
    const { folder, run, settings } = setUp();
    const root = folder('sync', [TWO, 'Other~D293CE43.ynab4']);
    await run('setup', '--folder', root);
    await run('use', 'Other');
    expect(settings()).toEqual({ folder: root, budget: '/YNAB/Other~D293CE43.ynab4' });
    await run('setup', '--folder', root);
    expect(settings()).toEqual({ folder: root, budget: '/YNAB/Other~D293CE43.ynab4' });
    expect(await run('setup')).toContain(`Commands use the budget folder ${root}`);
    expect(settings().folder).toBe(root);
  });

  it('forgets a budget the new folder does not have', async () => {
    const { folder, run, settings } = setUp();
    await run('setup', '--folder', folder('first'));
    const second = folder('second', ['Other~D293CE43.ynab4']);
    await run('setup', '--folder', second);
    expect(settings()).toEqual({ folder: second, budget: '/YNAB/Other~D293CE43.ynab4' });
  });

  it('works with a settings.json that only names a budget', async () => {
    const { folder, run, state, settingsFile } = setUp();
    const root = folder('sync');
    mkdirSync(join(state, '..'), { recursive: true });
    writeFileSync(settingsFile, JSON.stringify({ budget: BUDGET }));
    expect(await run('accounts', '--folder', root)).toContain('Wallet');
  });

  it('that has gone is an error, not Dropbox and not a new folder', async () => {
    const { folder, run, state } = setUp();
    const root = folder('drive');
    await run('setup', '--folder', root);
    writeFileSync(state, JSON.stringify({ [TOKEN_KEY]: JSON.stringify(FAKE_TOKEN) }));
    rmSync(root, { recursive: true });
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    for (const args of [['accounts'], ['setup'], ['create-budget', 'New'], ['budgets']])
      await expect(run(...args)).rejects.toThrow(/budget folder .+ isn’t there/);
    expect(network).not.toHaveBeenCalled();
    expect(existsSync(root)).toBe(false);
  });

  it('is never passed over for Dropbox when settings.json can’t be read', async () => {
    const { folder, run, settingsFile } = setUp();
    await run('setup', '--folder', folder('sync'));
    writeFileSync(settingsFile, '{');
    await expect(run('accounts')).rejects.toThrow(/settings\.json can’t be read/);
  });

  it('is forgotten by a sign-in, which keeps a budget Dropbox has too', async () => {
    const { folder, run, settings, signIn } = setUp();
    const root = folder('sync');
    await run('setup', '--folder', root);
    const out = await signIn(folder('cloud'));
    expect(out).toContain(`Commands now use Dropbox, not the folder ${root}`);
    expect(settings()).toEqual({ budget: BUDGET });
    expect(await run('accounts')).toContain('Wallet');
  });

  it('is forgotten by a sign-in, with a budget Dropbox does not have', async () => {
    const { folder, run, settings, signIn } = setUp();
    await run('setup', '--folder', folder('sync'));
    await signIn(folder('cloud', ['Other~D293CE43.ynab4']));
    expect(settings()).toEqual({});
    expect(await run('accounts')).toContain('Wallet');
  });
});

describe('signing in through setup, with a folder remembered', () => {
  it('goes back to Dropbox, even with a token from before', async () => {
    const { folder, run, settings, state } = setUp();
    await run('setup', '--folder', folder('sync'));
    writeFileSync(state, JSON.stringify({ [TOKEN_KEY]: JSON.stringify(FAKE_TOKEN) }));
    const cloud = fakeDropbox(folder('cloud'));
    vi.stubGlobal('fetch', async (to: string, init?: RequestInit) => {
      if (String(to).endsWith('/oauth2/token'))
        return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 14400 }));
      if (String(to).endsWith('/get_current_account'))
        return new Response(JSON.stringify({ email: 'someone@example.com' }));
      return cloud.fetch(to, init);
    });
    await run('setup', '--start');
    expect(settings().folder).toBeDefined();
    expect(await run('setup', '--finish', 'CODE')).toContain('Commands now use Dropbox');
    expect(settings()).toEqual({ budget: BUDGET });
  });
});

describe('after a write to a folder', () => {
  it('says it was saved there, in text and as --json’s savedTo; reads and dry runs don’t', async () => {
    const { folder, run } = setUp();
    const root = folder('sync');
    await run('setup', '--folder', root);
    expect(await run('accounts')).not.toMatch(SAVED);
    expect(await run('create-group', 'Dry', '--dry-run')).not.toMatch(SAVED);
    expect(await run('create-group', 'Fun')).toMatch(SAVED);
    expect(JSON.parse(await run('create-group', 'More', '--json')).savedTo).toBe(root);
    expect(JSON.parse(await run('create-group', 'Third', '--dry-run', '--json')).savedTo).toBeUndefined();
    expect(JSON.parse(await run('accounts', '--json')).savedTo).toBeUndefined();
  });

  it('says it after create-budget', async () => {
    const { folder, run } = setUp();
    await run('setup', '--folder', folder('sync', []));
    expect(await run('create-budget', 'Home')).toMatch(SAVED);
  });

  it('is said by no write to Dropbox', async () => {
    const { folder, run, signIn } = setUp();
    await signIn(folder('cloud'));
    expect(await run('create-group', 'Fun')).not.toMatch(/Saved to the folder/);
  });

  it('has its setup told to assistants', () => {
    expect(skillText()).toContain('setup --folder');
  });
});
