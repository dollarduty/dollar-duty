// Starting from nothing through the command line, as a person's assistant does after `duty setup`: list budgets, create
// one (which every command then uses with no budget argument), pick another with `use`, add accounts and undo one; the
// browser sign-in's listener; and the skill setup gives assistants. A local folder stands in for Dropbox.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/main';
import { installSkill, isInstalled, nodeProblem, RUN, skillText } from '../../src/cli/setup';
import { GUIDE } from '../../src/engine/agent/guide';
import { browserSignIn, SIGN_IN_RETURN_URL } from '../../src/cli/sign-in';

function setUp(withFixture: boolean) {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-setup-'));
  const root = join(work, 'root');
  mkdirSync(join(root, 'YNAB'), { recursive: true });
  if (withFixture)
    cpSync(join(__dirname, '..', 'fixtures', 'Two~D293CE43.ynab4'), join(root, 'YNAB', 'Two~D293CE43.ynab4'), {
      recursive: true,
    });
  const state = join(work, 'state.json');
  const run = async (...args: string[]) => {
    const lines: string[] = [];
    await runCli([...args, '--state', state, '--folder', root], { out: (text) => lines.push(text) });
    return lines.join('\n');
  };
  return { work, root, state, run };
}

describe('a budget from nothing, with no budget argument', () => {
  it('creates a budget, uses it by default, adds accounts, and undoes one', async () => {
    const { run } = setUp(false);
    expect(await run('budgets')).toContain('No budgets yet');
    await expect(run('accounts')).rejects.toThrow(/no budget yet/i);

    const created = await run('create-budget', 'Household', '--currency', 'INR');
    expect(created).toMatch(/Created the budget “Household” at \/YNAB\/Household~[0-9A-F]+\.ynab4/);
    expect(await run('budgets')).toMatch(/^\* Household/);

    expect(
      await run(
        'add-account',
        'Salary Account',
        '--type',
        'checking',
        '--balance',
        '52,340.50',
        '--date',
        '2026-10-31',
      ),
    ).toContain('Added Checking account “Salary Account”');
    const loan = await run(
      'add-account',
      'Bike Loan',
      '--type',
      'loan',
      '--balance',
      '84,000',
      '--date',
      '2026-10-31',
      '--json',
    );
    const parsed = JSON.parse(loan) as { type: string; onBudget: boolean; batch: string };
    expect(parsed).toMatchObject({ type: 'OtherLiability', onBudget: false });

    const accounts = JSON.parse(await run('accounts', '--json')) as { accounts: { name: string; working: number }[] };
    expect(accounts.accounts.map((a) => [a.name, a.working])).toEqual([
      ['Salary Account', 52340.5],
      ['Bike Loan', -84000],
    ]);
    await expect(run('add-account', 'salary account', '--type', 'savings')).rejects.toThrow(/already exists/);

    await run('undo');
    const after = JSON.parse(await run('accounts', '--json')) as { accounts: { name: string }[] };
    expect(after.accounts.map((a) => a.name)).toEqual(['Salary Account']);
  });

  it('asks which budget when there are several, and `use` picks one by name', async () => {
    const { run } = setUp(true);
    await run('create-budget', 'Second');
    // create-budget made Second the one in use; a fresh state has no choice yet.
    const fresh = setUp(true);
    await fresh.run('create-budget', 'Another');
    const other = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-state-'));
    const lines: string[] = [];
    const runFresh = (...args: string[]) =>
      runCli([...args, '--state', join(other, 'state.json'), '--folder', fresh.root], { out: (t) => lines.push(t) });
    await expect(runFresh('accounts')).rejects.toThrow(/There are 2 budgets: .*Pick one/);
    await runFresh('use', 'two');
    expect(lines.at(-1)).toContain('/YNAB/Two~D293CE43.ynab4');
    await runFresh('accounts');
    expect(lines.at(-1)).toContain('Wallet');
    await expect(runFresh('use', 'Nope')).rejects.toThrow(/No budget called “Nope”/);
  });

  it('dry-run makes no budget', async () => {
    const { run } = setUp(false);
    const said = await run('create-budget', 'Test', '--dry-run');
    expect(said).toContain('Dry run');
    expect(said).toContain('YNAB4’s numbers');
    expect(await run('budgets')).toContain('No budgets yet');
  });
});

describe('create-budget --rules', () => {
  it('makes the budget on the rules asked for, over the ones it would pick', async () => {
    const { run } = setUp(false);
    const made = async (name: string, ...more: string[]) =>
      (JSON.parse(await run('create-budget', name, ...more, '--json')) as { rules: string }).rules;
    expect(await made('First', '--rules', 'new-ynab')).toBe('nynab');
    expect(await made('Second', '--rules', 'ynab4')).toBe('ynab4');
    expect(await made('Third')).toBe('nynab');
  });

  it('refuses rules it does not know, and makes nothing', async () => {
    const { run } = setUp(false);
    await expect(run('create-budget', 'Test', '--rules', 'other')).rejects.toThrow(/Rules must be ynab4 or new-ynab/);
    expect(await run('budgets')).toContain('No budgets yet');
  });

  it('is what the guide and the skill have assistants ask the person about', () => {
    expect(GUIDE).toContain('Are you used to budgeting in');
    for (const text of [GUIDE, skillText()]) expect(text).toContain('--rules new-ynab');
    expect(skillText()).toContain('used to budgeting in nYNAB');
  });
});

describe('the browser sign-in', () => {
  it('listens on this computer, names itself in the state, and trades the code it is sent back', async () => {
    const calls: unknown[] = [];
    const dropbox = {
      beginSignIn: async (appKey: string, redirectUri?: string, state?: string) => {
        calls.push({ appKey, redirectUri, state });
        return {
          url: `https://www.dropbox.com/oauth2/authorize?state=${encodeURIComponent(state ?? '')}`,
          verifier: 'v',
        };
      },
      finishSignIn: async (o: unknown) => void calls.push(o),
    };
    let page = '';
    await browserSignIn({
      dropbox: dropbox as never,
      appKey: 'key',
      log: () => undefined,
      // The browser, after Dropbox and the site's redirect (cliSignInReturn): back to the listener with the code.
      open: (url) => {
        const state = new URL(url).searchParams.get('state') ?? '';
        const port = state.split(':')[1];
        void fetch(`http://127.0.0.1:${port}/dropbox?code=abc&state=${encodeURIComponent(state)}`).then(async (r) => {
          page = await r.text();
        });
      },
    });
    const [begin, finish] = calls as [{ state: string; redirectUri: string }, Record<string, string>];
    expect(begin.redirectUri).toBe(SIGN_IN_RETURN_URL);
    expect(begin.state).toMatch(/^cli:\d{4,5}:[A-Za-z0-9_-]{32}$/);
    expect(finish).toEqual({ code: 'abc', verifier: 'v', appKey: 'key', redirectUri: SIGN_IN_RETURN_URL });
    await new Promise((r) => setTimeout(r, 50));
    expect(page).toContain('signed in to Dropbox');
  });

  it('ignores a return with the wrong state, and gives up when the wait runs out', async () => {
    const dropbox = {
      beginSignIn: async (_k: string, _r?: string, state?: string) => ({
        url: `https://x.test/?state=${state}`,
        verifier: 'v',
      }),
      finishSignIn: async () => {
        throw new Error('must not trade a code from another sign-in');
      },
    };
    await expect(
      browserSignIn({
        dropbox: dropbox as never,
        appKey: 'key',
        log: () => undefined,
        waitMs: 300,
        open: (url) => {
          const port = (new URL(url).searchParams.get('state') ?? '').split(':')[1];
          void fetch(`http://127.0.0.1:${port}/dropbox?code=abc&state=cli:${port}:someoneelsesnonce0000`).catch(
            () => undefined,
          );
        },
      }),
    ).rejects.toThrow(/timed out/);
  });

  it('says how to sign in when the browser is on another computer, as it opens the page and when the wait runs out', async () => {
    const dropbox = {
      beginSignIn: async () => ({ url: 'https://x.test/', verifier: 'v' }),
      finishSignIn: async () => undefined,
    };
    for (const command of ['setup', 'sign-in'] as const) {
      const said: string[] = [];
      const wait = browserSignIn({
        dropbox: dropbox as never,
        appKey: 'key',
        log: (text) => said.push(text),
        waitMs: 20,
        open: () => undefined,
        command,
      });
      await expect(wait).rejects.toThrow(`${RUN} ${command} --start`);
      expect(said.join('\n')).toContain(`${RUN} ${command} --start`);
    }
  });
});

describe('setup', () => {
  it("writes the skill into each assistant's folder, allowing only the duty command", () => {
    const home = mkdtempSync(join(tmpdir(), 'dollar-duty-skill-'));
    const files = installSkill([join(home, '.claude', 'skills', 'dollar-duty')]);
    expect(files).toHaveLength(1);
    const text = readFileSync(files[0], 'utf8');
    expect(text).toBe(skillText());
    expect(text).toMatch(
      /^---\nname: dollar-duty\ndescription: .+\nallowed-tools: Bash\(npx -y dollar-duty@\S+:\*\)\n---/,
    );
    expect(text).toContain(`${RUN} guide`);
  });

  it('tells assistants to run the published package, never a script in a hidden folder, one command at a time', () => {
    expect(RUN).toMatch(/^npx -y dollar-duty@\S+$/);
    expect(skillText()).not.toMatch(/duty\.mjs|~\//);
    expect(skillText()).toContain('never joined with `&&`');
    expect(GUIDE).toContain('never joined with `&&`');
    for (const page of ['public/llms.txt', 'npm/README.md']) {
      const text = readFileSync(join(__dirname, '..', '..', page), 'utf8');
      expect(text).toContain('npx -y dollar-duty@latest setup');
      expect(text).not.toContain('node ~/');
    }
  });

  it('knows an installed duty from one npx fetched, and from another copy earlier on the PATH', () => {
    const work = mkdtempSync(join(tmpdir(), 'dollar-duty-installed-'));
    const copy = (name: string, bin: string) => {
      const file = join(work, name, 'node_modules', 'dollar-duty', 'duty.mjs');
      mkdirSync(join(file, '..'), { recursive: true });
      mkdirSync(join(work, name, bin), { recursive: true });
      writeFileSync(file, '');
      symlinkSync(file, join(work, name, bin, 'duty'));
      return { file, dir: join(work, name, bin), link: join(work, name, bin, 'duty') };
    };
    const global = copy('global', 'bin');
    const other = copy('other', 'bin');
    const npx = copy('_npx', join('node_modules', '.bin'));
    const path = (...dirs: string[]) => dirs.join(delimiter);

    expect(isInstalled(global.link, path('/nowhere', global.dir))).toBe(true);
    expect(isInstalled(npx.link, path(npx.dir, '/nowhere'))).toBe(false);
    expect(isInstalled(npx.link, path(npx.dir, global.dir))).toBe(false);
    expect(isInstalled(global.link, path(other.dir, global.dir))).toBe(false);
    expect(isInstalled(global.link, '/nowhere')).toBe(false);
  });

  it('refuses a Node too old to run it', () => {
    expect(nodeProblem('16.20.0')).toMatch(/needs Node 18/);
    expect(nodeProblem('18.0.0')).toBeNull();
  });
});
