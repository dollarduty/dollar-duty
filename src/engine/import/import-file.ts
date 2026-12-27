// The file a person chooses: a new-YNAB plan, or an Actual Budget export. Told apart by what is in it, not its name.
import { looksLikeActualExport, parseActualExport } from './actual';
import type { ActualBudget } from './actual-types';
import { parseNynabFile } from './nynab';
import type { NynabBudget } from '../core/nynab-types';

/** What was read. An Actual export is made a NynabBudget with `actualToNynab`, once the accounts have their types. */
export type ImportFile = { actual: ActualBudget; plan?: undefined } | { plan: NynabBudget; actual?: undefined };

export async function readImportFile(bytes: Uint8Array, name = ''): Promise<ImportFile> {
  if (looksLikeActualExport(bytes)) return { actual: await parseActualExport(bytes) };
  return { plan: await parseNynabFile(bytes, name) };
}
