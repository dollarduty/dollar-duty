// Only a budget whose own files can't be read is offered its latest backup (src/ui/tabs/budget/load-error.tsx). A sync
// that failed for any other reason (Dropbox down, the connection dropped, a bug) must not read as one, or the phone's
// one tap would roll a healthy budget back to a backup.

import { describe, expect, it } from 'vitest';
import { problemOf } from '../../src/engine/budget/session/problem';
import { openFolder, StoreFailure, type SyncIO, UnreadableBudgetError } from '../../src/engine/sync';

const B = '/b.ynab4';
const D = `${B}/data1~X`;
const device = JSON.stringify({
  formatVersion: '1.2',
  deviceGUID: 'GA',
  shortDeviceId: 'A',
  hasFullKnowledge: true,
  knowledge: 'A-1',
  knowledgeInFullBudgetFile: 'A-1',
  lastDataVersionFullyKnown: '4.2',
  highestDataVersionImported: '4.2',
});
const full = JSON.stringify({
  fileMetaData: { currentKnowledge: 'A-1', budgetDataVersion: '4.2', entityType: 'fileMetaData' },
  transactions: [],
});

function folder(yfull: string, readFails?: Error, failing = 'Budget.yfull'): SyncIO {
  const files: Record<string, string> = {
    [`${B}/Budget.ymeta`]: JSON.stringify({ formatVersion: '2', relativeDataFolderName: 'data1~X' }),
    [`${D}/devices/A.ydevice`]: device,
    [`${D}/GA/Budget.yfull`]: yfull,
  };
  return {
    async list(path) {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      return [
        ...new Set(
          Object.keys(files)
            .filter((f) => f.startsWith(prefix))
            .map((f) => f.slice(prefix.length).split('/')[0]),
        ),
      ];
    },
    async read(path) {
      if (readFails && path.endsWith(failing)) throw readFails;
      if (!(path in files)) throw new Error(`ENOENT ${path}`);
      return files[path];
    },
    async write() {},
    async create() {},
  };
}

/** What the phone's sync would report for this folder. */
async function problemFor(io: SyncIO) {
  try {
    await openFolder(io, B, { as: 'phone' });
    return null;
  } catch (e) {
    return problemOf(e, true);
  }
}

describe('which failed loads offer a backup', () => {
  it('loads a readable budget', async () => {
    expect(await problemFor(folder(full))).toBeNull();
  });

  it('a budget whose full file is not JSON is unreadable', async () => {
    const io = folder('{"fileMetaData": tru');
    await expect(openFolder(io, B, { as: 'phone' })).rejects.toBeInstanceOf(UnreadableBudgetError);
    expect((await problemFor(io))?.kind).toBe('unreadable');
  });

  it('a dropped connection while downloading the budget is not unreadable', async () => {
    expect((await problemFor(folder(full, new StoreFailure('transport', 'socket hang up'))))?.kind).toBe('transport');
  });

  it('any other error is a failed sync, not an unreadable budget', async () => {
    expect((await problemFor(folder(full, new Error('Dropbox answered 500'))))?.kind).toBe('failed');
    expect(problemOf(new TypeError('Failed to fetch'), true).kind).toBe('failed');
  });

  it('a device file Dropbox failed to send is not unreadable, though no full file is left to load', async () => {
    expect(
      (await problemFor(folder(full, new StoreFailure('transport', 'socket hang up'), 'A.ydevice')))?.kind,
    ).not.toBe('unreadable');
    expect((await problemFor(folder(full, new Error('Dropbox answered 503'), 'A.ydevice')))?.kind).toBe('failed');
  });

  it('a full file that parses but this app fails to take in is a failed sync, not an unreadable budget', async () => {
    const odd = JSON.stringify({
      fileMetaData: { currentKnowledge: 'A-1', budgetDataVersion: '4.2', entityType: 'fileMetaData' },
      transactions: 7,
    });
    expect((await problemFor(folder(odd)))?.kind).toBe('failed');
  });
});
