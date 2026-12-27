// Desktop's File → Load Another Version: a backup becomes the budget. Like
// desktop, the phone makes a new data folder, registers there, puts the backup's budget file in as its own
// Budget.yfull, and points Budget.ymeta at the new folder. Every other device finds the folder changed under it and
// registers again, loading the restored budget; what it had not synced is lost, as on desktop.
import { type Backup, readBackup } from './backups';
import { APP_NAME, CLIENT_ID } from './client';
import { DEVICE_FORMAT_VERSION, type DeviceFile, parseMeta } from './formats';
import { join, type BrowseIO } from './io';
import { CURRENT_DATA_VERSION } from './model';
import { Knowledge } from './vv';

export interface Restored {
  /** The new data folder's name, relativeDataFolderName. */
  dataFolder: string;
  /** This device's letter there. */
  letter: string;
  /** The knowledge the restored budget starts at. */
  knowledge: string;
}

/**
 * Restores `backup` as this device (`me`). `hex` gives the new folder's eight random hex digits, as desktop's
 * folders have. Everything is written into the new folder first; Budget.ymeta is written last,
 * so a restore cut off part-way leaves the budget as it was (and an unused folder).
 */
export async function restoreBackup(
  io: BrowseIO,
  budgetPath: string,
  backup: Backup,
  me: { deviceGUID: string; friendlyName: string },
  hex: () => string,
): Promise<Restored> {
  const contents = await readBackup(io, budgetPath, backup);
  const knowledge = Knowledge.parse(contents.knowledgeText);
  if (!knowledge) throw new Error(`${backup.file} does not say what it holds.`);
  const metaPath = join(budgetPath, 'Budget.ymeta');
  const meta = parseMeta(await io.read(metaPath));
  // createNewDataFolderAndRegister: "data<n>-" and eight hex digits, n one more than the folders in the budget folder.
  const entries = await io.entries(budgetPath);
  const folders = entries.filter((e) => e.folder).length;
  let dataFolder = `data${folders + 1}-${hex()}`;
  while (entries.some((e) => e.name.toLowerCase() === dataFolder.toLowerCase()))
    dataFolder = `data${folders + 1}-${hex()}`;
  const dataPath = join(budgetPath, dataFolder);
  const text = knowledge.toString();
  // The first letter in an empty folder: A. The device holds the restored budget as its full file.
  const device: DeviceFile = {
    formatVersion: DEVICE_FORMAT_VERSION,
    deviceGUID: me.deviceGUID,
    shortDeviceId: 'A',
    YNABVersion: APP_NAME,
    deviceType: 'Web',
    clientId: CLIENT_ID,
    friendlyName: me.friendlyName,
    hasFullKnowledge: true,
    knowledge: text,
    knowledgeInFullBudgetFile: text,
    lastDataVersionFullyKnown: CURRENT_DATA_VERSION,
    highestDataVersionImported: null,
  };
  await io.create(join(dataPath, 'devices', 'A.ydevice'), JSON.stringify(device, null, '\t'));
  // The backup's file as it is, as desktop moves it into place.
  await io.create(join(dataPath, me.deviceGUID, 'Budget.yfull'), contents.text);
  await io.write(metaPath, JSON.stringify({ ...meta, relativeDataFolderName: dataFolder }, null, '\t'));
  return { dataFolder, letter: 'A', knowledge: text };
}
