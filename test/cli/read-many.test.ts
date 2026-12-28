// `duty read`: several reads in one run, over a temp copy of the Two fixture in a local folder.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runCli } from '../../src/cli/main';
import { wordsOf } from '../../src/cli/read-many';

function setUp() {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-read-'));
  const root = join(work, 'root');
  const name = 'Two~D293CE43.ynab4';
  cpSync(join(__dirname, '..', 'fixtures', name), join(root, 'YNAB', name), { recursive: true });
  const said: string[] = [];
  const run = async (...args: string[]) => {
    said.length = 0;
    await runCli([...args, '--state', join(work, 'state.json'), '--folder', root], { out: (t) => said.push(t) });
    return said.join('\n');
  };
  return { run, said };
}

it('answers each read as the command alone does, at one version', async () => {
  const { run } = setUp();
  const lines = ['accounts', 'budget 2025-11', "transactions --account 'Test Account'"];
  const alone = [
    await run('accounts', '--json'),
    await run('budget', '2025-11', '--json'),
    await run('transactions', '--account', 'Test Account', '--json'),
  ].map((t) => JSON.parse(t));
  const { results, version } = JSON.parse(await run('read', ...lines, '--json'));
  expect(results.map((r: object) => ({ ...r, version }))).toEqual(
    alone.map((r, i) => ({ ...r, command: lines[i], version })),
  );
  const text = await run('read', ...lines);
  for (const r of alone) expect(text).toContain(r.summary);
});

it('refuses, before reading anything, a write, an unknown command and an option the read would ignore', async () => {
  const { run, said } = setUp();
  await expect(run('read', 'accounts', 'assign 2025-11 Groceries 5')).rejects.toThrow(/assign changes the budget/);
  await expect(run('read', 'nope')).rejects.toThrow(/can’t run “nope”/);
  await expect(run('read', 'accounts --budget Other')).rejects.toThrow(/accounts has no --budget/);
  await expect(run('read')).rejects.toThrow(/Missing commands/);
  expect(said).toEqual([]);
});

it('gives the other answers when one read fails, and still ends as a failure', async () => {
  const { run, said } = setUp();
  await expect(run('read', 'transactions --account Nowhere', 'accounts')).rejects.toThrow('1 of 2 reads failed');
  expect(said.join('\n')).toMatch(/== transactions --account Nowhere\nFailed: [\s\S]*== accounts\n[\s\S]*Wallet/);
});

it('splits words as a shell does, and names a quote left open', () => {
  expect(wordsOf(`transactions  --payee "Trader Joe's" --memo ''`)).toEqual([
    'transactions',
    '--payee',
    "Trader Joe's",
    '--memo',
    '',
  ]);
  expect(() => wordsOf("transactions --payee Joe's")).toThrow(/left open/);
});
