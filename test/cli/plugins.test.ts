// Plugins on the command line: found beside the state file, run like any command, and kept to what the commands allow.
// The sample in `duty plugins` is run as printed, so it can't go out of date.
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/main';
import { folderBytes } from '../agent/helpers';

const BUDGET = '/YNAB/Two~D293CE43.ynab4';

function setUp(plugins: Record<string, string> = {}) {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-plugins-'));
  const root = join(work, 'root');
  cpSync(join(__dirname, '../fixtures/Two~D293CE43.ynab4'), join(root, 'YNAB/Two~D293CE43.ynab4'), { recursive: true });
  mkdirSync(join(work, 'plugins'));
  for (const [name, text] of Object.entries(plugins)) writeFileSync(join(work, 'plugins', name), text);
  const warned: string[] = [];
  const run = async (args: string[], stdin = '') => {
    const said: string[] = [];
    await runCli([...args, '--state', join(work, 'state.json'), '--folder', root, '--budget', BUDGET], {
      out: (t) => said.push(t),
      warn: (t) => warned.push(t),
      readStdin: async () => stdin,
    });
    return said.join('\n');
  };
  const json = async (...args: string[]) => JSON.parse(await run([...args, '--json']));
  return { work, root, run, json, warned };
}

const plugin = (body: string, more = '') =>
  `export default { api: 1, name: 'p', commands: [{ name: 'mine', about: 'does mine', ${more} async run(budget, input) { ${body} } }] };`;
const available = async (cli: ReturnType<typeof setUp>, month: string, name: string) =>
  (await cli.json('budget', month)).categories.find((c: { name: string }) => c.name === name).available;

describe('plugins', () => {
  it('adds its command to help and runs it with its inputs, the ledger and the other commands’ results', async () => {
    const cli = setUp({
      'mine.mjs': plugin(
        `const { accounts } = await budget.run('accounts'); return { summary: input.word + ' ' + budget.money(1.5), same: accounts.length === budget.ledger.accounts.length, loud: input.loud };`,
        `inputs: { word: { from: 'word', shown: '<word>', need: 'a word' }, loud: { from: 'flag', on: 'loud', shown: '--loud' } },`,
      ),
    });
    expect(await cli.run(['help'])).toContain('mine <word> [--loud]');
    expect(await cli.json('mine', 'hi', '--loud')).toMatchObject({ summary: 'hi $1.50', same: true, loud: true });
    await expect(cli.run(['mine'])).rejects.toThrow('Missing a word.');
  });

  it('makes all of a command’s changes one undo, and none of them on --dry-run or when it fails', async () => {
    const two = `await budget.run('create-group', { name: 'Made' }); await budget.run('create-category', { group: 'Made', name: 'Here' });`;
    const cli = setUp({
      'a.mjs': plugin(
        `${two} return { summary: String(budget.ledger.groups.some((g) => g.name === 'Made')) };`,
        'writes: true,',
      ),
      'b.mjs': plugin(`${two} throw new Error('stopped');`, 'writes: true,').replace(`'mine'`, `'fails'`),
    });
    const has = async () => (await cli.run(['categories'])).includes('Here');
    // The first command also adds this device to the budget; from here on only a change writes.
    expect(await has()).toBe(false);
    // The device's own notes on what it has read (its .ydevice and full file) are no change to the budget; diffs are.
    const changes = () => Object.keys(folderBytes(cli.root)).filter((path) => path.endsWith('.ydiff'));
    const before = changes();
    expect(before).not.toEqual([]);
    // It sees its own changes even while they are only tried.
    expect(await cli.run(['mine', '--dry-run'])).toContain('nothing written.\ntrue');
    await expect(cli.run(['fails'])).rejects.toThrow('stopped');
    expect(await has()).toBe(false);
    expect(changes()).toEqual(before);
    expect(await cli.json('mine')).toMatchObject({ changed: true, batch: expect.stringMatching(/^batch-/) });
    expect(changes().length).toBeGreaterThan(before.length);
    expect(await has()).toBe(true);
    await cli.run(['undo']);
    expect(await has()).toBe(false);
  });

  it('can’t change the budget without saying it writes, nor run what can’t be made together', async () => {
    const cli = setUp({
      'mine.mjs': plugin(
        `return budget.run(input.name, { name: 'X' });`,
        `inputs: { name: { from: 'word', shown: '<name>', need: 'name' } },`,
      ),
    });
    await expect(cli.run(['mine', 'create-group'])).rejects.toThrow('doesn’t say it writes');
    await expect(cli.run(['mine', 'undo'])).rejects.toThrow('A plugin can’t run “undo”');
    expect(await cli.run(['categories'])).not.toContain('X (');
  });

  it('leaves out a plugin it can’t load, says why, and runs everything else', async () => {
    const cli = setUp({
      'broken.mjs': 'export default {',
      'clash.mjs': plugin('').replace(`'mine'`, `'accounts'`),
      'late.mjs': plugin('').replace('api: 1', 'api: 2'),
      'option.mjs': plugin('', `inputs: { payee: { from: 'flag', on: 'payee', shown: '--payee' } },`),
    });
    expect((await cli.json('accounts')).accounts).toHaveLength(3);
    expect(cli.warned).toEqual([
      expect.stringContaining('broken.mjs wasn’t loaded'),
      expect.stringContaining('already a command called “accounts”'),
      expect.stringContaining('version 2 of the plugin API'),
      expect.stringContaining('uses --payee in another way'),
    ]);
  });

  it('prints a sample that works as it is printed', async () => {
    const sample = (await setUp().run(['plugins'])).split('```js\n')[1].split('```')[0];
    const cli = setUp({ 'sweep.mjs': sample });
    const month = new Date().toISOString().slice(0, 7);
    await cli.run(['assign', month, 'Phone', '30']);
    const left = await available(cli, month, 'Phone');
    const fuel = await available(cli, month, 'Fuel');
    expect(left).toBeGreaterThan(0);
    expect((await cli.json('sweep', 'Phone', 'Fuel')).moved).toBe(left);
    expect(await available(cli, month, 'Phone')).toBe(0);
    expect(await available(cli, month, 'Fuel')).toBe(fuel + left);
  });
});

describe('the subscriptions plugin', () => {
  it('finds what is paid at even gaps, with its yearly cost and rise, and leaves the rest out', async () => {
    const cli = setUp();
    cpSync(join(__dirname, '../../plugins/subscriptions.mjs'), join(cli.work, 'plugins/subscriptions.mjs'));
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    const row = (payee: string, days: number, amount: string) => ({
      account: 'Savings',
      date: ago(days),
      amount,
      payee,
    });
    const rows = [
      row('Filmbox', 92, '-10'),
      row('Filmbox', 61, '-10'),
      row('Filmbox', 31, '-12'),
      row('Filmbox', 1, '-12'),
      row('Paper', 15, '-3'),
      row('Paper', 8, '-3'),
      row('Paper', 1, '-3'),
      // Uneven gaps, uneven amounts, stopped long ago, and only twice.
      row('Grocer', 40, '-20'),
      row('Grocer', 33, '-20'),
      row('Grocer', 2, '-20'),
      row('Power', 61, '-20'),
      row('Power', 31, '-90'),
      row('Power', 1, '-45'),
      row('Gym', 200, '-9'),
      row('Gym', 170, '-9'),
      row('Gym', 140, '-9'),
      row('New', 31, '-5'),
      row('New', 1, '-5'),
    ];
    await cli.run(['add-transactions', '-'], JSON.stringify(rows));
    const found = await cli.json('subscriptions', '--account', 'Savings');
    expect(found.subscriptions).toEqual([
      { payee: 'Paper', every: 'week', amount: 3, perYear: 156, last: ago(1), rose: null },
      { payee: 'Filmbox', every: 'month', amount: 12, perYear: 144, last: ago(1), rose: { from: 10, since: ago(31) } },
    ]);
    expect(found.perYear).toBe(300);
  });
});
