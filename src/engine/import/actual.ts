// Read-only reading of an Actual Budget export: a zip holding db.sqlite and metadata.json, either at the zip root or
// together in one folder (github.com/actualbudget/actual/packages/loot-core/src/server/cloud-storage.ts exportBuffer / importBuffer;
// github.com/actualbudget/actual/packages/desktop-client/src/components/modals/manager/ImportActualModal.tsx). Nothing is converted or
// written; the result is the plain data described in actual-types.ts.
import { readZip } from '../sync/zip';
import { readSchedules } from './actual-schedules';
import {
  categoryResolver,
  countUnread,
  firstMonthOf,
  type Lookups,
  readAccounts,
  readBudgeted,
  readBuffered,
  readCategories,
  readCategoryGroups,
  readNotes,
  readPayees,
  readPreferences,
  readTransactions,
  type Tables,
  tablesOf,
} from './actual-tables';
import type { ActualBudget } from './actual-types';
import { NotActualError } from './actual-values';
import { readSqliteTables, SqliteError } from './sqlite';

/** What `parseNynab` says of an Actual Budget export, which import-file.ts reads before it gets there. */
export const NOT_YNAB_BUT_ACTUAL =
  'This is an Actual Budget export (a zip of db.sqlite and metadata.json), not a YNAB plan.';

const decode = new TextDecoder();

/** Whether `bytes` is a zip whose entries include db.sqlite and metadata.json in the same folder, as Actual exports. */
export function looksLikeActualExport(bytes: Uint8Array): boolean {
  return actualDirOf(zipEntryNames(bytes)) !== null;
}

/** The text-decoded form of `looksLikeActualExport`, for callers that already hold a file's text (parseNynab). */
export function looksLikeActualZipText(text: string): boolean {
  return text.startsWith('PK\u0003\u0004') && text.includes('db.sqlite') && text.includes('metadata.json');
}

async function unzip(bytes: Uint8Array): Promise<{ metadata: Uint8Array; database: Uint8Array }> {
  let entries: Awaited<ReturnType<typeof readZip>>;
  try {
    entries = await readZip(bytes);
  } catch (e) {
    const why = e instanceof Error && e.message ? `: ${e.message}` : '';
    throw new NotActualError(`This isn’t an Actual Budget export: it can’t be opened as a zip file${why}.`);
  }
  const names = entries.map((e) => e.name);
  const dir = actualDirOf(names);
  if (dir === null) {
    throw new NotActualError(
      'This isn’t an Actual Budget export: the zip doesn’t contain db.sqlite and metadata.json together.',
    );
  }
  const metaEntry = entries.find((e) => e.name === `${dir}metadata.json`);
  const dbEntry = entries.find((e) => e.name === `${dir}db.sqlite`);
  if (!metaEntry || !dbEntry)
    throw new NotActualError('This isn’t an Actual Budget export: db.sqlite or metadata.json is missing.');
  return { metadata: metaEntry.data, database: dbEntry.data };
}

function budgetName(data: Uint8Array): string {
  let metadata: unknown;
  try {
    metadata = JSON.parse(decode.decode(data));
  } catch {
    throw new NotActualError('The Actual Budget export’s metadata.json is damaged.');
  }
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new NotActualError('The Actual Budget export’s metadata.json is damaged.');
  }
  const meta = metadata as Record<string, unknown>;
  const metaName = typeof meta.budgetName === 'string' ? meta.budgetName.trim() : '';
  return metaName || 'Imported budget';
}

function openDatabase(data: Uint8Array): Tables {
  try {
    return tablesOf(
      readSqliteTables(
        data,
        new Set([
          'accounts',
          'categories',
          'category_groups',
          'payees',
          'transactions',
          'payee_mapping',
          'category_mapping',
          'preferences',
          'zero_budgets',
          'reflect_budgets',
          'zero_budget_months',
          'notes',
          'rules',
          'schedules',
          'schedules_next_date',
          'payee_locations',
        ]),
      ),
    );
  } catch (e) {
    if (e instanceof SqliteError)
      throw new NotActualError(`The Actual Budget export’s db.sqlite couldn’t be read: ${e.message}.`);
    throw e;
  }
}

/**
 * Read an Actual Budget export into plain data. Does not convert, write or change anything. Throws NotActualError when
 * the bytes aren't an Actual export (missing files, not SQLite, missing Actual tables) or it can't be read.
 */
export async function parseActualExport(bytes: Uint8Array): Promise<ActualBudget> {
  const { metadata, database } = await unzip(bytes);
  const name = budgetName(metadata);
  const tables = openDatabase(database);
  for (const table of ['accounts', 'categories', 'category_groups', 'payees', 'transactions']) tables.need(table);

  const preferences = readPreferences(tables);
  const accounts = readAccounts(tables);
  const categories = readCategories(tables);
  const { payees, resolvePayee } = readPayees(tables);
  const look: Lookups = {
    accountIds: new Set(accounts.map((a) => a.id)),
    resolveCategory: categoryResolver(tables, new Set(categories.map((k) => k.id))),
    resolvePayee,
  };
  const notes = readNotes(tables);
  return {
    name,
    preferences,
    accounts,
    categoryGroups: readCategoryGroups(tables),
    categories,
    payees,
    transactions: readTransactions(tables, look),
    budgeted: readBudgeted(tables, preferences.budgetType, categories),
    buffered: readBuffered(tables, preferences.budgetType),
    firstMonth: firstMonthOf(tables),
    notes,
    schedules: readSchedules(tables, look),
    unread: countUnread(tables, categories, notes),
  };
}

/** The folder holding both db.sqlite and metadata.json ('' for the root, or one shared folder), or null. */
function actualDirOf(names: string[] | null): string | null {
  if (!names) return null;
  const dbDirs = names
    .filter((n) => n === 'db.sqlite' || n.endsWith('/db.sqlite'))
    .map((n) => n.slice(0, -'db.sqlite'.length));
  const metaDirs = names
    .filter((n) => n === 'metadata.json' || n.endsWith('/metadata.json'))
    .map((n) => n.slice(0, -'metadata.json'.length));
  const shared = dbDirs.filter((dir) => metaDirs.includes(dir));
  if (shared.includes('')) return '';
  return shared.length === 1 ? shared[0] : null;
}

/** Entry names from a zip's central directory, without decompressing any entry; null when it isn't a zip. */
function zipEntryNames(bytes: Uint8Array): string[] | null {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04)
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return null;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    if (at + 46 + nameLength > bytes.length) return null;
    names.push(decode.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}
