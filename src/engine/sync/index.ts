// A YNAB 4 budget folder, read and written the way desktop does, by this browser as one more device of the
// budget. Everything else in this folder is how; this is what the rest of the app uses.
export type { Entity } from './model';
export type { BrowseIO, SyncIO } from './io';
export { join, StoreFailure } from './io';
export type { Choice } from './find';
export type { DeviceKind, LetterUsage } from './letters';
export { budgetName, findBudgets } from './find';
export { exchange, OlderFolderError, type Reached } from './exchange';
export { UnreadableBudgetError } from './load';
export { SNAPSHOT_EVERY_MS } from './snapshot';
export { type Adoptable, adoptDevice, ChooseDeviceError, ReplacedError } from './adopt';
export { LETTER_LIMIT } from './letters';
export { APP_NAME, CLIENT_ID, isOurDevice } from './client';
export { type Editing, Replica } from './replica';
export { grantingLocks, type LockManagerLike, SyncUnsupportedError, UPGRADE_TEXT, withSyncLock } from './lock';
export { MemoryIO } from './memory-io';
export {
  type Backup,
  backupName,
  backupsToDelete,
  listBackups,
  makeBackup,
  parseBackupName,
  readBackup,
} from './backups';
export { type Restored, restoreBackup } from './restore';
export { type BudgetRules, RULES_FILE, type ReadRules, readRules } from './rules-file';
export {
  type Entries,
  type EntriesKind,
  entriesFileName,
  KINDS,
  laterVersion,
  readEntries,
  type ReadEntries,
  writeEntries,
} from './entries-file';
export {
  type BudgetType,
  budgetNameProblem,
  type CategoryGroups,
  type Created,
  createBudget,
  LOCAL_CATEGORIES,
  type NewBudget,
  newBudgetEntities,
  renameBudget,
  STARTING_CATEGORIES,
  uniqueBudgetName,
  writeNewBudget,
} from './create-budget';

// Reading a folder without being a device of it: what desktop or the phone would load, for the harness and tests.
export { openFolder, readSnapshot } from './open-folder';
export { serializeFull } from './model';
export { Knowledge } from './vv';
