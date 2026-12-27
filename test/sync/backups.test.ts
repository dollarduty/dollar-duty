// Desktop's backups (src/engine/sync/backups.ts) and Load Another Version (restore.ts), on the test budget desktop wrote.
import { describe, expect, it } from 'vitest';
import {
  type Backup,
  backupName,
  backupsToDelete,
  exchange,
  listBackups,
  makeBackup,
  openFolder,
  parseBackupName,
  readBackup,
  restoreBackup,
} from '../../src/engine/sync';
import { BUDGET, DATA, loadFixture } from '../support/fixture';

const GUID = '8A370C32-4394-4C7F-D1C5-062E4FA26BC8';
const at = (iso: string) => new Date(iso);
const backup = (iso: string): Backup => ({
  file: backupName(at(iso), 'B', GUID),
  time: at(iso),
  letter: 'B',
  deviceGUID: GUID,
});

describe('names', () => {
  it('are Backup_<UTC time>_<letter>_<GUID>.y4backup, read back as desktop reads them', () => {
    expect(backupName(at('2026-10-17T02:38:04.512Z'), 'B', GUID)).toBe(`Backup_2026-10-17T02-38-04_B_${GUID}.y4backup`);
    expect(parseBackupName(`Backup_2022-11-12T15-35-28_A_2E438B86-2A75-5B16-2741-07F744BFE226.y4backup`)).toEqual({
      file: 'Backup_2022-11-12T15-35-28_A_2E438B86-2A75-5B16-2741-07F744BFE226.y4backup',
      time: at('2022-11-12T15:35:28Z'),
      letter: 'A',
      deviceGUID: '2E438B86-2A75-5B16-2741-07F744BFE226',
    });
    // Names desktop would skip.
    expect(parseBackupName('Budget.ymeta')).toBeNull();
    expect(parseBackupName('Backup_2022-11-12T15-35-28_A.y4backup')).toBeNull();
    expect(parseBackupName('Backup_soon_A_GUID.y4backup')).toBeNull();
  });
});

describe('the schedule desktop deletes old backups by', () => {
  it('keeps the newest ten whatever their age', () => {
    const ten = Array.from({ length: 10 }, (_, i) => backup(`2026-10-26T10:${String(59 - i).padStart(2, '0')}:00Z`));
    expect(backupsToDelete(ten, at('2026-10-26T12:00:00Z'))).toEqual([]);
  });

  it('past them, in the last week, keeps one each hour: a backup whose neighbours are both within the hour goes', () => {
    // Fifteen a minute apart, newest first: the five past the newest ten are within an hour of each other.
    const all = Array.from({ length: 15 }, (_, i) => backup(`2026-10-26T10:${String(59 - i).padStart(2, '0')}:00Z`));
    expect(backupsToDelete(all, at('2026-10-26T12:00:00Z')).map((b) => b.time.toISOString())).toEqual([
      '2026-10-26T10:48:00.000Z',
      '2026-10-26T10:47:00.000Z',
      '2026-10-26T10:46:00.000Z',
    ]);
  });

  it('keeps backups an hour or more apart, and thins older ones by a day, then by fifteen days', () => {
    const hours = Array.from({ length: 14 }, (_, i) => backup(new Date(Date.UTC(2026, 9, 26, 23 - i)).toISOString()));
    expect(backupsToDelete(hours, at('2026-10-27T00:00:00Z'))).toEqual([]);
    // Past the newest ten, four from 10–13 days ago, a few hours apart: the middle two go.
    const days = [
      ...Array.from({ length: 10 }, (_, i) => backup(new Date(Date.UTC(2026, 9, 26, 23 - i)).toISOString())),
      ...['2026-10-16T12:00:00Z', '2026-10-16T08:00:00Z', '2026-10-16T04:00:00Z', '2026-10-16T00:00:00Z'].map(backup),
    ];
    expect(backupsToDelete(days, at('2026-10-27T00:00:00Z')).map((b) => b.time.toISOString())).toEqual([
      '2026-10-16T08:00:00.000Z',
      '2026-10-16T04:00:00.000Z',
    ]);
  });
});

describe('making and reading a backup', () => {
  it('zips the budget at its knowledge, which reads back as the same budget', async () => {
    const io = loadFixture();
    const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
    const name = await makeBackup(
      io,
      BUDGET,
      { shortDeviceId: 'B', deviceGUID: GUID },
      desktop.entities,
      desktop.knowledge.toString(),
      at('2026-10-26T14:03:22Z'),
    );
    expect(name).toBe(`Backup_2026-10-26T14-03-22_B_${GUID}.y4backup`);
    const [listed] = await listBackups(io, BUDGET);
    const read = await readBackup(io, BUDGET, listed);
    expect(read.knowledgeText).toBe('A-67');
    expect(read.settings).toBeNull();
    expect([...read.entities.keys()].sort()).toEqual([...desktop.entities.keys()].sort());
    expect(read.entities.get('3192A8BB-0172-7830-F16F-9A65B6B6911B')).toEqual(
      desktop.entities.get('3192A8BB-0172-7830-F16F-9A65B6B6911B'),
    );
  });

  it('deletes what the schedule says before making the new one', async () => {
    const io = loadFixture();
    for (let i = 0; i < 15; i++)
      await io.createBytes(
        `${BUDGET}/${backupName(at(`2026-10-26T10:${String(59 - i).padStart(2, '0')}:00Z`), 'A', 'OLD')}`,
        new Uint8Array([1]),
      );
    const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
    await makeBackup(
      io,
      BUDGET,
      { shortDeviceId: 'B', deviceGUID: GUID },
      desktop.entities,
      'A-67',
      at('2026-10-26T12:00:00Z'),
    );
    expect((await listBackups(io, BUDGET)).length).toBe(13);
  });
});

describe('Load Another Version', () => {
  it('makes a new data folder holding the backup as this device’s full file, and points the budget at it', async () => {
    const io = loadFixture();
    const before = await openFolder(io, BUDGET, { as: 'desktop' });
    await makeBackup(
      io,
      BUDGET,
      { shortDeviceId: 'A', deviceGUID: 'DESKTOP' },
      before.entities,
      before.knowledge.toString(),
      at('2026-10-26T10:00:00Z'),
    );
    // A change after the backup, which the restore takes back.
    const phone = { deviceGUID: null, newDeviceGUID: GUID, friendlyName: 'My iPhone' };
    await exchange(
      io,
      BUDGET,
      phone,
      (r) => r.write('LATER', { entityType: 'payee', name: 'Later', enabled: true }),
      Date.now,
    );
    expect((await openFolder(io, BUDGET, { as: 'desktop' })).entities.has('LATER')).toBe(true);

    const [chosen] = await listBackups(io, BUDGET);
    const restored = await restoreBackup(
      io,
      BUDGET,
      chosen,
      { deviceGUID: GUID, friendlyName: 'My iPhone' },
      () => '0A1B2C3D',
    );
    expect(restored).toEqual({ dataFolder: 'data2-0A1B2C3D', letter: 'A', knowledge: 'A-67' });
    expect(JSON.parse(io.files.get(`${BUDGET}/Budget.ymeta`)!)).toMatchObject({
      relativeDataFolderName: 'data2-0A1B2C3D',
    });
    // The old data folder is left as it was.
    expect(io.files.has(`${DATA}/devices/A.ydevice`)).toBe(true);
    expect(JSON.parse(io.files.get(`${BUDGET}/data2-0A1B2C3D/devices/A.ydevice`)!)).toMatchObject({
      deviceGUID: GUID,
      shortDeviceId: 'A',
      hasFullKnowledge: true,
      knowledge: 'A-67',
      knowledgeInFullBudgetFile: 'A-67',
    });

    // Desktop, opening it, loads the backup: the later change is gone.
    const after = await openFolder(io, BUDGET, { as: 'desktop' });
    expect(after.entities.has('LATER')).toBe(false);
    expect([...after.entities.keys()].sort()).toEqual([...before.entities.keys()].sort());
  });

  it('keeps naming its full file as it syncs on, so other devices still load the budget', async () => {
    const io = loadFixture();
    const before = await openFolder(io, BUDGET, { as: 'desktop' });
    await makeBackup(
      io,
      BUDGET,
      { shortDeviceId: 'A', deviceGUID: 'DESKTOP' },
      before.entities,
      before.knowledge.toString(),
      at('2026-10-26T10:00:00Z'),
    );
    const [chosen] = await listBackups(io, BUDGET);
    await restoreBackup(io, BUDGET, chosen, { deviceGUID: GUID, friendlyName: 'My iPhone' }, () => '0A1B2C3D');

    const next = await exchange(
      io,
      BUDGET,
      { deviceGUID: GUID, newDeviceGUID: 'UNUSED', friendlyName: 'My iPhone' },
      (r) => r.write('NEW', { entityType: 'payee', name: 'New', enabled: true }),
      Date.now,
    );
    expect(next.device).toMatchObject({ deviceGUID: GUID, shortDeviceId: 'A' });
    expect(next.published).toBe('A-67_A-68.ydiff');
    expect(JSON.parse(io.files.get(`${BUDGET}/data2-0A1B2C3D/devices/A.ydevice`)!)).toMatchObject({
      hasFullKnowledge: true,
      knowledgeInFullBudgetFile: 'A-67',
      knowledge: 'A-68',
    });
    const desktop = await openFolder(io, BUDGET, { as: 'desktop' });
    expect(desktop.entities.get('NEW')).toMatchObject({ name: 'New', entityVersion: 'A-68' });
    expect(desktop.entities.size).toBe(before.entities.size + 1);
  });

  it('refuses a backup it cannot read, and leaves the budget as it was', async () => {
    const io = loadFixture();
    await io.createBytes(
      `${BUDGET}/${backupName(at('2026-10-26T10:00:00Z'), 'A', 'X')}`,
      new TextEncoder().encode('not a zip'),
    );
    const meta = io.files.get(`${BUDGET}/Budget.ymeta`);
    const [chosen] = await listBackups(io, BUDGET);
    await expect(
      restoreBackup(io, BUDGET, chosen, { deviceGUID: GUID, friendlyName: 'My iPhone' }, () => '0A1B2C3D'),
    ).rejects.toThrow('Not a zip file');
    expect(io.files.get(`${BUDGET}/Budget.ymeta`)).toBe(meta);
    expect([...io.files.keys()].some((k) => k.includes('data2-'))).toBe(false);
  });
});
