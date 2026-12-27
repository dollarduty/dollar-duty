// @vitest-environment happy-dom
// Importing an Actual Budget export through its own step, on both views: the words name Actual, new YNAB's numbers aren't
// offered, each account's type can be chosen, and the budget is made with it.
import '../support/dom';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopProvider } from '../../src/desktop/data/context';
import { ImportBudget } from '../../src/desktop/app/ImportBudget';
import { RULES_WORDS } from '../../src/engine/budget/model';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import { MemoryIO, openFolder } from '../../src/engine/sync';
import { readZip, writeZip } from '../../src/engine/sync/zip';
import { importWordsFor, NYNAB_IMPORT_WORDS as W } from '../../src/engine/words/nynab-import';
import { BudgetProvider, DeviceProvider } from '../../src/ui/context';
import { installIos } from '../../src/ui/kit';
import { ImportBudgetPages } from '../../src/ui/sheets/pickers/import-budget';
import { importTourStore } from '../../src/ui/sheets/pickers/import-tour-store';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { act, render } from '../support/render';

installIos();
const EXPORT = readFileSync(join(__dirname, '../fixtures/actual/envelope.zip'));
const P = importWordsFor('Actual');

function setup() {
  const io = new MemoryIO();
  const origin = new Origin(io);
  origin.now = new Date(2026, 11, 22, 12).getTime();
  const budget = createBudget(origin.tab(io));
  const device = {
    settings: origin.settings,
    builtInAppKey: false,
    storageKept: () => true,
    account: origin.account,
    view: origin.view,
    site: SITE,
  } as unknown as Device;
  return { io, origin, budget, device };
}

let host: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 22, 12) });
  host = document.body.appendChild(document.createElement('div'));
});
afterEach(async () => {
  await act(() => render(null, host));
  host.remove();
  vi.useRealTimers();
});

const button = (words: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(words));

async function pickFile(data: Uint8Array) {
  await act(() => button(W.sources.actual.title)?.click());
  const input = host.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([data as BlobPart], 'export.zip')] });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function pickExport() {
  await pickFile(EXPORT);
  await vi.waitFor(() => expect(host.textContent).toContain(P.match(6)));
}

/** The export with `change` made to its database. */
async function changedExport(change: (db: DatabaseSync) => void): Promise<Uint8Array> {
  const dir = mkdtempSync(join(tmpdir(), 'dd-actual-'));
  const path = join(dir, 'db.sqlite');
  try {
    const entries = await readZip(new Uint8Array(EXPORT));
    const changed = entries.map((entry) => {
      if (!entry.name.endsWith('db.sqlite')) return entry;
      writeFileSync(path, entry.data);
      const db = new DatabaseSync(path);
      change(db);
      db.close();
      return { ...entry, data: new Uint8Array(readFileSync(path)) };
    });
    return await writeZip(changed.map((e) => ({ name: e.name, data: e.data, modified: new Date(2026, 0, 1) })));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** The export with one of its transactions in it twice, as only a damaged file has. */
const damagedExport = () =>
  changedExport((db) => {
    db.exec(`CREATE TABLE loose AS SELECT * FROM transactions;
      INSERT INTO loose SELECT * FROM transactions WHERE tombstone = 0 AND isChild = 0 LIMIT 1;`);
    // Views and triggers name the table, so it is changed where the file lists its tables.
    db.enableDefensive?.(false);
    db.exec(`PRAGMA writable_schema = ON;
      DELETE FROM sqlite_master WHERE type = 'table' AND name = 'transactions';
      UPDATE sqlite_master SET name = 'transactions', tbl_name = 'transactions' WHERE name = 'loose';`);
  });
const DAMAGED =
  'The Actual Budget export is damaged: two of its transactions or split lines have the same id, so they can’t be told apart. Export it from Actual again and choose the new file.';

async function chooseType(select: HTMLSelectElement | null | undefined, type: string) {
  if (!select) throw new Error('no type menu');
  await act(() => {
    select.value = type;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

async function typeOfVisa(io: MemoryIO, path: string) {
  const { entities } = await openFolder(io, path, { as: 'desktop' });
  return [...entities.values()].find((e) => e.accountName === 'Visa')?.accountType;
}

describe('importing from Actual Budget', () => {
  it('on desktop, shows Actual’s figures and makes the budget with the type chosen', async () => {
    const { io, budget, device } = setup();
    const made = vi.spyOn(budget, 'importBudget');
    await act(() =>
      render(
        createElement(
          DesktopProvider,
          { budgets: budget, device } as never,
          createElement(ImportBudget, { onOpenYnab4: () => {}, onCancel: () => {} }),
        ),
        host,
      ),
    );
    await pickExport();
    expect(host.textContent).not.toContain(RULES_WORDS.importInstead.button);
    expect(host.textContent).toContain(P.differenceTitle(7, 9, 0));
    expect(host.textContent).toContain('Nothing changes in Actual');
    await chooseType(
      host.querySelector<HTMLSelectElement>(`select[aria-label="${W.preview.typeOf('Visa')}"]`),
      'CreditCard',
    );
    await act(() => button(W.preview.importButton)?.click());
    await vi.waitFor(() => expect(made).toHaveBeenCalled());
    const path = await made.mock.results[0].value;
    expect(await typeOfVisa(io, path)).toBe('CreditCard');
  });

  it('on the phone, the same', async () => {
    const { io, origin, budget, device } = setup();
    let path = '';
    await act(() =>
      render(
        createElement(
          DeviceProvider,
          { value: device },
          createElement(
            BudgetProvider,
            { value: budget },
            createElement(ImportBudgetPages, { onOpenYnab4: () => {}, onImported: (p) => (path = p) }),
          ),
        ),
        host,
      ),
    );
    await pickExport();
    expect(host.textContent).not.toContain(RULES_WORDS.importInstead.button);
    expect(host.textContent).toContain(P.differenceTitle(7, 9, 0));
    await chooseType(host.querySelector<HTMLSelectElement>('select[aria-label="Visa"]'), 'CreditCard');
    await act(() => button(W.preview.importButton)?.click());
    await vi.waitFor(() => expect(path).not.toBe(''));
    expect(await typeOfVisa(io, path)).toBe('CreditCard');
    expect(importTourStore(origin.settings).kept(path)).toMatchObject({ app: 'Actual', accounts: 6 });
  });

  it('says on both views why an export with a repeated id or a mistyped year is refused, and imports nothing', async () => {
    const mistyped = await changedExport((db) =>
      db.exec(`UPDATE transactions SET date = 22061205 WHERE id = (
        SELECT t.id FROM transactions t JOIN accounts a ON a.id = t.acct
        WHERE a.name = 'Visa' AND t.tombstone = 0 AND t.isChild = 0 AND t.isParent = 0 AND t.transferred_id IS NULL LIMIT 1)`),
    );
    const files: [Uint8Array, string][] = [
      [await damagedExport(), DAMAGED],
      [mistyped, 'the transaction of 2206-12-05 in Visa'],
    ];
    const { budget, device } = setup();
    const made = vi.spyOn(budget, 'importBudget');
    const desktop = createElement(
      DesktopProvider,
      { budgets: budget, device } as never,
      createElement(ImportBudget, { onOpenYnab4: () => {}, onCancel: () => {} }),
    );
    const phone = createElement(
      DeviceProvider,
      { value: device },
      createElement(
        BudgetProvider,
        { value: budget },
        createElement(ImportBudgetPages, { onOpenYnab4: () => {}, onImported: () => {} }),
      ),
    );
    for (const view of [desktop, phone])
      for (const [file, why] of files) {
        await act(() => render(null, host));
        await act(() => render(view, host));
        await pickFile(file);
        await vi.waitFor(() => expect(host.textContent).toContain(why));
        expect(button(W.preview.importButton)).toBeUndefined();
      }
    expect(made).not.toHaveBeenCalled();
  });
});
