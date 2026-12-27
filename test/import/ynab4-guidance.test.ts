// Importing a budget is for new YNAB. A YNAB 4 budget folder, or a zip of one, is recognised and told how to open it
// from Dropbox instead of being called YNAB's spreadsheet export.
import { describe, expect, it } from 'vitest';
import { isYnab4Zip, NotNynabError, parseNynabFile, YNAB4_GUIDANCE } from '../../src/engine/import';
import { writeZip } from '../../src/engine/sync/zip';
import { budget } from './household';

const enc = new TextEncoder();
const at = new Date(2026, 0, 1);
const zipOf = (names: string[]) => writeZip(names.map((name) => ({ name, data: enc.encode('{}'), modified: at })));

describe('telling a YNAB4 budget from an nYNAB plan in Import', () => {
  it('names a zipped YNAB4 budget folder, with the Dropbox guidance, not the spreadsheet error', async () => {
    expect(isYnab4Zip(['Home~D293CE43.ynab4/Budget.yfull', 'Home~D293CE43.ynab4/Budget.ymeta'])).toBe(true);
    expect(isYnab4Zip(['Budget.yfull'])).toBe(true);
    expect(isYnab4Zip(['Plan.csv', 'Register.csv'])).toBe(false);
    expect(isYnab4Zip(['db.sqlite', 'metadata.json'])).toBe(false);

    const zip = await zipOf(['Home~D293CE43.ynab4/Budget.yfull', 'Home~D293CE43.ynab4/Budget.ymeta']);
    const error = await parseNynabFile(zip, 'Home.zip').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NotNynabError);
    expect(error).toMatchObject({ spreadsheet: false, ynab4: true });
    expect((error as Error).message).toContain('This ZIP holds a YNAB4 budget, not an nYNAB plan.');
    expect((error as Error).message).toContain(YNAB4_GUIDANCE);
    expect(YNAB4_GUIDANCE).toContain('open straight from Dropbox');
  });

  it('names a YNAB4 folder or budget file by its name, before reading its bytes as JSON', async () => {
    const error = await parseNynabFile(enc.encode(JSON.stringify(budget())), 'Home~D293CE43.ynab4').catch(
      (e: unknown) => e,
    );
    expect(error).toMatchObject({ spreadsheet: false, ynab4: true });
    expect((error as Error).message).toContain('This is a YNAB4 budget, not an nYNAB plan.');
    expect((error as Error).message).toContain(YNAB4_GUIDANCE);
    await expect(parseNynabFile(enc.encode('{}'), 'Budget.yfull')).rejects.toMatchObject({ ynab4: true });
  });

  it('still calls YNAB’s spreadsheet export a spreadsheet, and reads a real nYNAB plan', async () => {
    const spreadsheet = await zipOf(['Plan.csv', 'Register.csv']);
    const error = await parseNynabFile(spreadsheet, 'export.zip').catch((e: unknown) => e);
    expect(error).toMatchObject({ spreadsheet: true, ynab4: false });
    expect((error as Error).message).toContain('spreadsheet export');
    // What the two CSVs really lack: they do mark transfers and splits.
    expect((error as Error).message).toContain('account types, targets and scheduled transactions');
    expect((error as Error).message).not.toMatch(/transfers|splits/);

    const plan = await parseNynabFile(enc.encode(JSON.stringify({ data: { plan: budget() } })), 'plan.json');
    expect(plan.name).toBe('Household');
  });
});
