// A phone with the sample budget open, driven only through the budget's public door: synced once, then offline,
// so what is changed on it waits the way it waits on a phone with no signal.
import type { Change } from '../../src/engine/budget/changes';
import type { Draft } from '../../src/engine/budget/model';
import { createBudget } from './one-budget';
import type { PhoneChoices } from '../../src/engine/budget/session/journal';
import { MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DATA, DESKTOP } from './fixture';
import { Origin } from './origin';
import { desktopVersion, sampleBudget } from './sample-budget';

export async function offlinePhone(
  io: MemoryIO = sampleBudget(),
  choices: Partial<PhoneChoices> = {},
  fullFiles?: boolean,
) {
  const origin = new Origin(io);
  origin.choices.set(choices);
  const budget = createBudget({ ...origin.tab(), ...(fullFiles !== undefined && { fullFiles: () => fullFiles }) });
  budget.open(BUDGET);
  await budget.sync();
  origin.online = false;
  return {
    origin,
    budget,
    io,
    /** Makes the changes, one after another as the screens do, and returns what the screens then show. */
    change(...changes: Change[]) {
      for (const c of changes) budget.change(c);
      return budget.view();
    },
    /** Back online: syncs what waits, and returns what the screens then show. */
    async online() {
      origin.online = true;
      await budget.sync();
      return budget.view();
    },
  };
}

/** A new transaction as the entry sheet makes it; anything not given is empty. */
export const add = (d: Partial<Draft>): Change => ({
  add: {
    accountId: 'CHK',
    transferAccountId: null,
    date: '2026-10-20',
    amount: -1,
    payee: null,
    categoryId: null,
    memo: '',
    cleared: false,
    flag: null,
    ...d,
  },
});

/** Desktop writes these entities as its next diff (after everything the sample budget holds), as YNAB 4 names it. */
export function desktopWrites(io: MemoryIO, items: Record<string, unknown>[], step = 1) {
  const v = desktopVersion() + step - 1;
  io.files.set(
    `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
    JSON.stringify({
      shortDeviceId: 'A',
      startVersion: `A-${v}`,
      endVersion: `A-${v + 1}`,
      items: items.map((i) => ({ entityVersion: `A-${v + 1}`, ...i })),
    }),
  );
}

/**
 * A budget of only these entities, as desktop made it: an empty Budget.yfull, then the entities in one diff, each
 * with a version of its own. At the sample budget's paths, so the other helpers here work on it.
 */
export function desktopBudget(entities: Record<string, unknown>[]): MemoryIO {
  const io = new MemoryIO();
  const n = entities.length;
  const guid = DESKTOP.split('/').pop()!;
  io.files.set(
    `${BUDGET}/Budget.ymeta`,
    JSON.stringify({ formatVersion: '1.2', relativeDataFolderName: DATA.split('/').pop() }),
  );
  io.files.set(
    `${DATA}/devices/A.ydevice`,
    JSON.stringify({
      formatVersion: '1.2',
      deviceGUID: guid,
      shortDeviceId: 'A',
      YNABVersion: 'Desktop version: YNAB 4 v4.3.855',
      deviceType: 'Desktop (AIR), OS:Mac OS',
      friendlyName: 'Mac',
      hasFullKnowledge: true,
      knowledge: `A-${n}`,
      knowledgeInFullBudgetFile: 'A-0',
      lastDataVersionFullyKnown: '4.2',
      highestDataVersionImported: '4.2',
    }),
  );
  io.files.set(
    `${DESKTOP}/Budget.yfull`,
    JSON.stringify({
      fileMetaData: { entityType: 'fileMetaData', currentKnowledge: 'A-0', budgetDataVersion: '4.2' },
      accounts: [],
      payees: [],
      transactions: [],
      monthlyBudgets: [],
      masterCategories: [],
    }),
  );
  const items = entities.map((e, i) => ({ ...e, entityVersion: `A-${i + 1}` }));
  io.files.set(
    `${DESKTOP}/A-0_A-${n}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: 'A-0', endVersion: `A-${n}`, items }),
  );
  return io;
}

/**
 * Desktop takes in everything in the folder, then changes one entity and publishes it, as YNAB 4 does: the whole
 * entity, stamped with desktop's next counter, in a diff that starts from all it has seen.
 */
export async function desktopEdits(io: MemoryIO, entityId: string, patch: Record<string, unknown>) {
  const { entities, knowledge } = await openFolder(io, BUDGET, { as: 'desktop' });
  const start = knowledge.toString();
  const next = knowledge.get('A') + 1;
  const end = start
    .split(',')
    .map((e) => (e.startsWith('A-') ? `A-${next}` : e))
    .join(',');
  const current = entities.get(entityId);
  if (!current) throw new Error(`Desktop has no ${entityId}`);
  const item = { ...current, ...patch, entityVersion: `A-${next}` };
  io.files.set(
    `${DESKTOP}/${start}_A-${next}.ydiff`,
    JSON.stringify({ shortDeviceId: 'A', startVersion: start, endVersion: end, items: [item] }),
  );
}
