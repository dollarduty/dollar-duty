// The command line as a host of the app: it reads and syncs a copy of the sample budget, keeps its device between runs, and
// refuses a second sync while one holds the lock. Every run uses a state file of its own, never the person's, and a budget in
// a temporary folder: the fake Dropbox's, through the same Dropbox client the phone uses, or a plain folder on this computer
// (src/adapters/local) given to `--folder`. The same tests run on both, except where a test is about one of the two storages.
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { TOKEN_KEY } from '../../src/adapters/dropbox';
import { status } from '../../src/cli/main';
import { budgetKeys } from '../../src/engine/budget/session/journal';
import { FAKE_TOKEN, fakeDropbox } from '../support/fake-dropbox';

const budget = '/YNAB/Two~D293CE43.ynab4';

/** A command line over one fresh copy of the sample budget, in Dropbox through the fake or in a folder on this computer. */
function setUp({ local }: { local: boolean }) {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-cli-'));
  const root = join(work, local ? 'budget' : 'dropbox');
  const state = join(work, 'state.json');
  cpSync(join(__dirname, '..', 'fixtures', 'Two~D293CE43.ynab4'), join(root, 'YNAB', 'Two~D293CE43.ynab4'), {
    recursive: true,
  });
  // Only Dropbox is given a token: a folder on this computer must work with a state file that has none, and never ask.
  const dropbox = local ? undefined : fakeDropbox(root);
  if (dropbox) writeFileSync(state, JSON.stringify({ [TOKEN_KEY]: JSON.stringify(FAKE_TOKEN) }));
  const deviceFolder = () => join(root, 'YNAB', 'Two~D293CE43.ynab4', 'data1~D830554C', 'devices');
  return {
    root,
    state,
    dropbox,
    deviceFolder,
    devices: () => readdirSync(deviceFolder()).sort(),
    run: (o: { category?: string } = {}) =>
      status({ budget, state, folder: local ? root : undefined, fetch: dropbox?.fetch, ...o }),
  };
}

type Cli = ReturnType<typeof setUp>;

/** A state file whose device has been told it is a new device, as the app's Choose Device screen tells it. */
function newDevice(file: string) {
  writeFileSync(file, JSON.stringify({ [budgetKeys().devices]: JSON.stringify({ [budget]: { isNew: true } }) }));
}

describe.each([
  ['Dropbox', false],
  ['a folder on this computer', true],
] as const)('the command line over %s', (_name, local) => {
  let cli: Cli;
  beforeEach(() => {
    cli = setUp({ local });
  });

  it('prints the current month, one line per category, with the amounts the budget computes', async () => {
    const lines = await cli.run({ category: 'Groceries' });
    // Dollar Duty's own figure for this copy; not yet checked against desktop's Available for this month.
    expect(lines).toEqual(['Groceries\t$452.65']);
  });

  it('is one device: a second run finds the first one and registers nothing new', async () => {
    await cli.run();
    const after = cli.devices();
    const device = () => JSON.parse(readFileSync(join(cli.deviceFolder(), '0.ydevice'), 'utf8'));
    const first = device();
    await cli.run();
    expect(cli.devices()).toEqual(after);
    expect(after).toEqual(['0.ydevice', 'A.ydevice', 'B.ydevice']);
    // The same device; only the full file it keeps is new. The first sync makes the backup, the second writes the full
    // file and names it (send.ts fullFileStep).
    const second = device();
    const rest = ({ hasFullKnowledge: _h, knowledgeInFullBudgetFile: _k, ...r }: Record<string, unknown>) => r;
    expect(rest(second)).toEqual(rest(first));
    expect(first).toMatchObject({ hasFullKnowledge: false, knowledgeInFullBudgetFile: null });
    expect(second).toMatchObject({ hasFullKnowledge: true, knowledgeInFullBudgetFile: second.knowledge });
    expect(existsSync(join(dirname(cli.deviceFolder()), second.deviceGUID, 'Budget.yfull'))).toBe(true);
  });

  it('keeps the state file, which holds the Dropbox token, readable only by this user', async () => {
    await cli.run();
    expect(statSync(cli.state).mode & 0o777).toBe(0o600);
  });

  it('is refused while another sync holds the lock, and leaves the lock where it found it', async () => {
    const lock = `${cli.state}.lock`;
    writeFileSync(lock, '');
    await expect(cli.run()).rejects.toThrow(/is syncing/);
    expect(existsSync(lock)).toBe(true);
    expect(cli.devices()).toEqual(['A.ydevice', 'B.ydevice']);
  });

  it('removes its lock when it finishes', async () => {
    await cli.run();
    expect(existsSync(`${cli.state}.lock`)).toBe(false);
  });
});

describe('the command line over Dropbox', () => {
  let cli: Cli;
  beforeEach(() => {
    cli = setUp({ local: false });
  });

  it('registers its device with Dropbox’s "add", so a device file already in Dropbox is refused, not overwritten', async () => {
    // Another device took 0 after this one listed the folder: Dropbox has it, and must keep it.
    const listed = cli.dropbox!.fetch;
    let taken = false;
    cli.dropbox!.fetch = async (input, init) => {
      if (!taken && String(input).endsWith('/2/files/upload')) {
        taken = true;
        writeFileSync(join(cli.deviceFolder(), '0.ydevice'), 'another device');
      }
      return listed(input, init);
    };
    await cli.run().catch(() => undefined);
    expect(cli.dropbox!.uploads[0]).toMatchObject({
      path: expect.stringMatching(/\/0\.ydevice$/),
      mode: 'add',
      refused: true,
    });
    expect(readFileSync(join(cli.deviceFolder(), '0.ydevice'), 'utf8')).toBe('another device');
  });

  it('says to sign in when there is no Dropbox token, and touches nothing', async () => {
    writeFileSync(cli.state, '{}');
    await expect(cli.run()).rejects.toThrow(/sign-in/);
    expect(cli.dropbox!.uploads).toEqual([]);
  });
});

describe('the command line over a folder on this computer', () => {
  let cli: Cli;
  beforeEach(() => {
    cli = setUp({ local: true });
  });

  it('needs no Dropbox sign-in, and writes no token into its state file', async () => {
    await cli.run();
    expect(readFileSync(cli.state, 'utf8')).not.toContain(TOKEN_KEY);
  });

  it('registers two devices syncing at once under different device IDs, neither overwriting the other’s device file', async () => {
    // Two state files are two devices, each told what the app's Choose Device screen tells it (an already registered device
    // asks which one it is instead of spending a letter, on letters).
    const second = join(dirname(cli.state), 'second.json');
    for (const file of [cli.state, second]) newDevice(file);
    // They run at the same moment, so each lists the folder before either has registered: both would take 0, and only the
    // storage's create refusing one of them keeps them apart (exchange.ts registers a device ID; publish.ts claims a diff).
    await Promise.all([cli.run(), status({ budget, state: second, folder: cli.root })]);
    expect(cli.devices()).toEqual(['0.ydevice', '1.ydevice', 'A.ydevice', 'B.ydevice']);
    const read = (letter: string) =>
      JSON.parse(readFileSync(join(cli.deviceFolder(), `${letter}.ydevice`), 'utf8')) as {
        shortDeviceId: string;
        deviceGUID: string;
      };
    const registered = [read('0'), read('1')];
    expect(registered.map((device) => device.shortDeviceId)).toEqual(['0', '1']);
    // A device file that one had overwritten would name one device twice.
    expect(registered[0].deviceGUID).not.toBe(registered[1].deviceGUID);
  });
});
