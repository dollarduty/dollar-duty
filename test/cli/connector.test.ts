// `setup --connector`: the command line keeps a budget through an assistant's own Dropbox connector, with no sign-in. The
// connector is a real program here, the fake one, over a folder that stands for Dropbox.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli/main';

const TWO = 'Two~D293CE43.ynab4';
const TIMEOUT = 60_000;

let work: string;
let program: string;
let root: string;
beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-connector-'));
  // Setup writes the skill into the home folder: never the real one.
  vi.stubEnv('HOME', join(work, 'home'));
  root = join(work, 'dropbox');
  mkdirSync(join(root, 'YNAB'), { recursive: true });
  cpSync(join(__dirname, '..', 'fixtures', TWO), join(root, 'YNAB', TWO), { recursive: true });
  // Changed an hour ago: a file changed just now is never kept.
  const before = new Date(Date.now() - 3_600_000);
  for (const name of readdirSync(join(root, 'YNAB'), { recursive: true, encoding: 'utf8' })) {
    const file = join(root, 'YNAB', name);
    if (statSync(file).isFile()) utimesSync(file, before, before);
  }
  program = join(work, 'connector');
  const script = join(__dirname, '..', 'support', 'fake-connector.ts');
  writeFileSync(program, `#!/bin/sh\nexec "${process.execPath}" "${script}" "${root}" "$@"\n`, { mode: 0o755 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  connectorAt = '/nowhere';
  rmSync(work, { recursive: true, force: true });
});

/** Where the command line looks for Muse's connector: nowhere, unless a test says. */
let connectorAt = '/nowhere';
const run = async (...args: string[]) => {
  const said: string[] = [];
  await runCli([...args, '--state', join(work, 'duty', 'state.json'), '--app-key', 'app'], {
    out: (text) => said.push(text),
    warn: () => undefined,
    connectorAt,
  });
  return said.join('\n');
};
const settings = () => JSON.parse(readFileSync(join(work, 'duty', 'settings.json'), 'utf8'));
const copies = () => existsSync(join(work, 'duty', 'connector-files'));

describe('setup --connector', () => {
  it('is remembered, and later commands read and change the budget through it', { timeout: TIMEOUT }, async () => {
    expect(await run('setup', '--connector', program)).toContain(`Commands use the Dropbox connector ${program}`);
    expect(settings()).toEqual({ connector: program, budget: `/YNAB/${TWO}` });
    await run('add-account', 'Harbour Savings', '--type', 'Savings', '--balance', '125');
    expect(await run('accounts')).toContain('Harbour Savings');
    // The change is in "Dropbox" itself, for any other device.
    expect(await run('accounts', '--folder', root)).toContain('Harbour Savings');
  });

  it('is what plain setup does where Muse’s connector is, unless a sign-in is asked for', async () => {
    connectorAt = program;
    expect(await run('setup', '--start')).toContain('setup --finish <code>');
    expect(await run('setup')).toContain(`Commands use the Dropbox connector ${program}`);
    expect(settings().connector).toBe(program);
  });

  it('is not remembered when the connector does not work', async () => {
    await expect(run('setup', '--connector', join(work, 'nothing'))).rejects.toThrow();
    expect(existsSync(join(work, 'duty', 'settings.json'))).toBe(false);
  });

  it('gives way to a folder, or to signing out, and its copies go too', { timeout: TIMEOUT }, async () => {
    await run('setup', '--connector', program);
    await run('accounts');
    expect(copies()).toBe(true);
    await run('setup', '--folder', root);
    expect(settings()).toEqual({ folder: root, budget: `/YNAB/${TWO}` });
    expect(copies()).toBe(false);
    await run('setup', '--connector', program);
    await run('sign-out');
    expect(settings().connector).toBeUndefined();
    await expect(run('accounts')).rejects.toThrow(/Not signed in/);
  });

  it('goes with setup only, and not with --folder', async () => {
    await expect(run('accounts', '--connector', program)).rejects.toThrow(/goes with setup/);
    await expect(run('setup', '--connector', program, '--folder', root)).rejects.toThrow(/not both/);
  });
});
