// `duty import`: a whole budget from Actual Budget's export, a new-YNAB plan file, or new YNAB itself with a token (its
// network stood in for here). A local folder stands in for Dropbox. Balances are the ones the other app gives.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type CliDeps, runCli } from '../../src/cli/main';
import { skillText } from '../../src/cli/setup';
import { type ImportPreview, prepareImport } from '../../src/engine/agent/import';
import { GUIDE } from '../../src/engine/agent/guide';
import { budget } from '../import/household';

const FIXTURES = join(__dirname, '..', 'fixtures');
const ZIP = join(FIXTURES, 'actual', 'envelope.zip');
const PLAN = join(FIXTURES, 'nynab', 'example-plan.json');
const TOKEN = 'made-up-token';

function setUp(deps: CliDeps = {}) {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-import-'));
  const root = join(work, 'root');
  mkdirSync(join(root, 'YNAB'), { recursive: true });
  const run = async (...args: string[]) => {
    const lines: string[] = [];
    await runCli([...args, '--state', join(work, 'state.json'), '--folder', root], {
      ...deps,
      out: (text) => lines.push(text),
    });
    return lines.join('\n');
  };
  const json = async <T = ImportPreview & { path: string }>(...args: string[]) =>
    JSON.parse(await run(...args, '--json')) as T;
  const file = (name: string, text: string) => {
    writeFileSync(join(work, name), text);
    return join(work, name);
  };
  return { work, run, json, file, budgets: () => readdirSync(join(root, 'YNAB')).filter((n) => n.endsWith('.ynab4')) };
}

/** New YNAB's API with these plans, each the example plan; `asked` lists every call. */
function ynab(plans: { id: string; name: string }[]) {
  const asked: { url: string; auth: string }[] = [];
  const answer = async (url: string, init: RequestInit) => {
    asked.push({ url, auth: (init.headers as Record<string, string>).Authorization });
    return new Response(url.endsWith('/plans') ? JSON.stringify({ data: { plans } }) : readFileSync(PLAN, 'utf8'));
  };
  return { asked, fetch: answer as unknown as CliDeps['fetch'] };
}

describe('with a budget already in use', () => {
  it('imports and creates another, after the sync the command starts for the one in use', async () => {
    const { run, budgets } = setUp();
    await run('import', ZIP, '--name', 'First');
    await run('accounts');
    expect(await run('import', PLAN, '--name', 'Second')).toMatch(/^Imported to /);
    await run('accounts');
    // Second came from nYNAB, so a new one is on nYNAB’s numbers too.
    expect(await run('create-budget', 'Third')).toContain('nYNAB’s numbers');
    expect(
      budgets()
        .map((n) => n.split('~')[0])
        .sort(),
    ).toEqual(['First', 'Second', 'Third']);
  });
});

describe('the budget in use is no longer there', () => {
  it('says so, and which there are, not that Dropbox dropped', async () => {
    const { work, run, budgets } = setUp();
    await run('import', ZIP, '--name', 'Gone');
    const gone = join(work, 'root', 'YNAB', budgets()[0]);
    renameSync(gone, join(work, 'elsewhere'));
    await expect(run('accounts')).rejects.toThrow(/Gone~\w+\.ynab4 isn’t in .*There are none there/);
    renameSync(join(work, 'elsewhere'), gone.replace('Gone', 'Kept'));
    await expect(run('accounts')).rejects.toThrow(/isn’t in .*There are: Kept\. Pick one/);
  });
});

describe('import from Actual Budget', () => {
  const theirs = JSON.parse(readFileSync(join(FIXTURES, 'actual', 'envelope.json'), 'utf8')) as {
    accounts: Record<string, number>;
  };

  it('a dry run shows what it would make and writes nothing', async () => {
    const { run, json, budgets } = setUp();
    const made = await json('import', ZIP, '--dry-run');
    expect(made).toMatchObject({ ok: true, from: 'Actual', rules: 'ynab4', currency: 'USD', currencyGuessed: false });
    expect(made.accounts.every((a) => a.typeGuessed)).toBe(true);
    expect(await run('import', ZIP, '--dry-run')).toMatch(
      /^Dry run, no budget made\.[\s\S]*are guesses[\s\S]*wait for their yes/,
    );
    expect(budgets()).toEqual([]);
  });

  it('makes the budget with Actual’s balances and the types given, and uses it', async () => {
    const { json, file, budgets } = setUp();
    const { accounts } = await json('import', ZIP, '--dry-run');
    const [first, second] = accounts;
    const types = file(
      'types.json',
      JSON.stringify({ [first.name.toUpperCase()]: 'savings', [second.id as string]: 'credit-card' }),
    );
    const made = await json('import', ZIP, '--name', 'From Actual', '--types', types);
    expect(made.accounts[0]).toMatchObject({ type: 'Savings', typeGuessed: false });
    expect(made.accounts[1]).toMatchObject({ type: 'CreditCard', typeGuessed: false });
    for (const a of made.accounts) expect(a.balance, a.name).toBeCloseTo(theirs.accounts[a.id as string] / 100, 2);
    expect(budgets()).toHaveLength(1);
    // No budget argument: the import is the one commands use now.
    const after = await json<{ accounts: { name: string; working: number }[] }>('accounts');
    for (const a of after.accounts)
      expect(a.working, a.name).toBeCloseTo(made.accounts.find((b) => b.name === a.name)?.balance ?? Number.NaN, 2);
  });

  it('refuses a type for no account, an unknown kind, and an unknown currency, writing nothing', async () => {
    const { run, budgets } = setUp();
    await expect(run('import', ZIP, '--types', '{"Nope": "cash"}')).rejects.toThrow(/No account “Nope”/);
    const { accounts } = await setUp().json('import', ZIP, '--dry-run');
    await expect(run('import', ZIP, '--types', JSON.stringify({ [accounts[0].name]: 'piggy bank' }))).rejects.toThrow(
      /Unknown account type/,
    );
    await expect(run('import', ZIP, '--currency', 'XXX')).rejects.toThrow(/no currency XXX/);
    await expect(run('import', ZIP, '--rules', 'new-ynab')).rejects.toThrow(/nYNAB/);
    expect(budgets()).toEqual([]);
  });
});

describe('import from nYNAB', () => {
  it('a plan file, on either app’s numbers', async () => {
    const { json, run } = setUp();
    // Its own numbers unless asked, as on the import screens.
    const made = await json('import', PLAN, '--name', 'Example');
    expect(made).toMatchObject({ ok: true, from: 'YNAB', name: 'Example', rules: 'nynab', monthsThatDiffer: 0 });
    expect((await json('import', PLAN, '--dry-run', '--rules', 'new-ynab')).rules).toBe('nynab');
    expect((await json('import', PLAN, '--dry-run', '--rules', 'ynab4')).rules).toBe('ynab4');
    await expect(run('import', PLAN, '--types', '{}')).rejects.toThrow(/Actual/);
  });

  it('says to pass --rules ynab4 where its own numbers can’t be kept and YNAB4’s can, as the screens offer', async () => {
    const input = { file: { plan: budget() }, language: 'en-US', today: '2026-02-15' };
    const { preview } = await prepareImport(input);
    expect(preview).toMatchObject({ ok: false, rules: 'nynab' });
    expect(preview.summary).toContain('pass --rules ynab4');
    const other = await prepareImport({ ...input, rules: 'ynab4' });
    expect(other.preview).toMatchObject({ ok: true, rules: 'ynab4' });
    expect(other.preview.summary).not.toContain('pass --rules');
  });

  it('straight from YNAB, sending the token only to YNAB and never printing it', async () => {
    const api = ynab([
      { id: 'p1', name: 'Home' },
      { id: 'p2', name: 'Work' },
    ]);
    const { run, file, work } = setUp({ fetch: api.fetch });
    const token = file('token', `${TOKEN}\n`);
    await expect(run('import', '--ynab', '--token-file', token)).rejects.toThrow(/Home \(p1\), Work \(p2\)/);
    await expect(run('import', '--ynab', '--token-file', token, '--plan', 'Nope')).rejects.toThrow(
      /No YNAB plan “Nope”/,
    );
    const text = await run('import', '--ynab', '--token-file', token, '--plan', 'work');
    expect(text).toContain('Imported to /YNAB/');
    expect(text).not.toContain(TOKEN);
    expect(api.asked.at(-1)).toEqual({ url: 'https://api.ynab.com/v1/plans/p2', auth: `Bearer ${TOKEN}` });
    expect(api.asked.every((a) => a.url.startsWith('https://api.ynab.com/'))).toBe(true);
    for (const kept of ['state.json', 'settings.json'])
      if (existsSync(join(work, kept))) expect(readFileSync(join(work, kept), 'utf8')).not.toContain(TOKEN);
  });
});

describe('the token from the clipboard', () => {
  const copied = 'aB3_-'.repeat(9);
  it('is needed only for the dry run: the plan it kept is what is imported, then deleted', async () => {
    const api = ynab([{ id: 'p1', name: 'Home' }]);
    let clipboard = copied;
    const { run, json, budgets, work } = setUp({ fetch: api.fetch, clipboard: () => clipboard });
    const shown = await json<ImportPreview & { savedPlan: string }>(
      'import',
      '--ynab',
      '--token-clipboard',
      '--rules',
      'new-ynab',
      '--dry-run',
    );
    expect(shown.savedPlan).toBe(join(work, 'ynab-plan.json'));
    expect(statSync(shown.savedPlan).mode & 0o777).toBe(0o600);
    expect(readFileSync(shown.savedPlan, 'utf8')).not.toContain(copied);
    expect(budgets()).toEqual([]);
    clipboard = 'something else';
    const asked = api.asked.length;
    const made = await json('import', shown.savedPlan, '--rules', 'new-ynab');
    expect(made).toMatchObject({ ok: true, accounts: shown.accounts, counts: shown.counts, toBudget: shown.toBudget });
    expect(api.asked).toHaveLength(asked);
    expect(existsSync(shown.savedPlan)).toBe(false);
    // A new budget's version is one that can be passed back.
    expect(await run('accounts')).toMatch(/Version: 0$/);
    expect(await run('create-group', 'Made After', '--expect', '0')).toContain('Made After');
  });
  it('reads the plan with it, and never prints it', async () => {
    const api = ynab([{ id: 'p1', name: 'Home' }]);
    const text = await setUp({ fetch: api.fetch, clipboard: () => `${copied}\n` }).run(
      'import',
      '--ynab',
      '--token-clipboard',
      '--dry-run',
    );
    expect(text).toContain('Dry run');
    expect(text).not.toContain(copied);
    expect(api.asked[0].auth).toBe(`Bearer ${copied}`);
  });
  it('sends nothing anywhere, and shows nothing, when something else was copied', async () => {
    const api = ynab([{ id: 'p1', name: 'Home' }]);
    const { run } = setUp({ fetch: api.fetch, clipboard: () => 'a private note' });
    const failed = await run('import', '--ynab', '--token-clipboard').catch((e: Error) => e.message);
    expect(failed).toMatch(/isn’t a YNAB access token/);
    expect(failed).not.toContain('private note');
    expect(api.asked).toEqual([]);
  });
});

describe('an imported budget takes a new group, which goes before its first', () => {
  it.each([
    ['Actual', [ZIP]],
    ['nYNAB, on its numbers', [PLAN]],
    ['nYNAB, on YNAB4’s', [PLAN, '--rules', 'ynab4']],
  ])('%s', async (_, args) => {
    const { run } = setUp();
    await run('import', ...args);
    expect(await run('create-group', 'Made After')).toContain('Created group “Made After”');
    expect(await run('create-group', 'And Another')).toContain('Created group “And Another”');
  });
});

describe('what can’t be imported says what to do instead', () => {
  it.each([
    ['plan.csv', '"Month","Category Group/Category"\n', /--ynab --token-clipboard/],
    ['bank.csv', 'Date,Amount\n2026-12-01,5\n', /add its rows/],
    ['notes.json', '{"a": 1}', /./],
  ])('%s', async (name, text, says) => {
    const { run, file, budgets } = setUp();
    await expect(run('import', file(name, text))).rejects.toThrow(says);
    expect(budgets()).toEqual([]);
  });
  it('a YNAB4 budget folder', async () => {
    await expect(setUp().run('import', join(FIXTURES, 'Two~D293CE43.ynab4'))).rejects.toThrow(/nothing to import/);
  });
});

it('the guide and the skill cover every way to start', () => {
  for (const way of [
    'YNAB4 budget',
    'From nYNAB',
    'From Actual Budget',
    'screenshots',
    'QFX',
    '--token-clipboard',
    'https://app.ynab.com/settings/developer',
  ])
    expect(GUIDE).toContain(way);
  const actual = GUIDE.slice(GUIDE.indexOf('From Actual Budget:'), GUIDE.indexOf('From nothing ('));
  for (const step of ['Click Settings', 'click Export data', 'Downloads', 'metadata.json'])
    expect(actual).toContain(step);
  expect(skillText()).toContain('import --ynab');
  expect(skillText()).toContain('Actual Budget export');
});
