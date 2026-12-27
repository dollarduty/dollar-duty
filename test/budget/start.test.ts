// What the app does when nothing is open (Budgets.start): no list to choose from. The budget edited last opens; with
// none in the YNAB folder, someone who asked for a budget gets the starter one; for anyone else nothing is written and
// nothing opens: the person chooses to import, create, open another folder or try the demo. A folder that can't be read is never taken for an empty one.
import { describe, expect, it } from 'vitest';
import { createBudgets } from '../../src/engine/budget/session';
import { NEW_BUDGET_CHOICES, STARTER_CATEGORIES, starterBudget } from '../../src/engine/edit';
import { starterOf } from '../../src/engine/prefs/starter';
import { DEMO_BUDGET, demoIO } from '../../src/adapters/browser/demo';
import { type BrowseIO, findBudgets, MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET } from '../support/fixture';
import { Origin } from '../support/origin';
import { sampleBudget } from '../support/sample-budget';

const OTHER = '/YNAB/Other~11111111.ynab4';
const tab = (origin: Origin, folder?: BrowseIO) => origin.tab(folder);

describe('starting with nothing open', () => {
  it('opens the budget edited last, making no budget', async () => {
    const io = sampleBudget();
    for (const [k, v] of [...io.files]) io.files.set(k.replace(BUDGET, OTHER), v);
    for (const k of io.files.keys())
      if (k.endsWith('.ydevice'))
        io.modified.set(k, k.startsWith(OTHER) ? '2026-10-01T10:00:00Z' : '2026-11-20T10:00:00Z');
    const budgets = createBudgets(tab(new Origin(io)));
    expect(await budgets.start()).toBeNull();
    expect(budgets.opened().path).toBe(BUDGET);
    expect(budgets.opened().view().loaded).toBe(true);
    expect((await findBudgets(io)).map((c) => c.name)).toEqual(['Other', 'Test']);
  });

  it('writes nothing and opens nothing when the YNAB folder has no budget, and says so', async () => {
    const io = new MemoryIO();
    const budgets = createBudgets(tab(new Origin(io)));
    expect(await budgets.start()).toEqual({ kind: 'no-budget' });
    expect(io.files.size).toBe(0);
    expect(budgets.opened().path).toBe('');
  });

  it('writes nothing when asked twice at once, in one tab or two', async () => {
    const io = new MemoryIO();
    const origin = new Origin(io);
    const one = createBudgets(tab(origin));
    const two = createBudgets(tab(origin));
    expect(await Promise.all([one.start(), one.start(), two.start()])).toEqual([
      { kind: 'no-budget' },
      { kind: 'no-budget' },
      { kind: 'no-budget' },
    ]);
    expect(io.files.size).toBe(0);
  });

  it('writes nothing when the folder can’t be read, and says why', async () => {
    const io = new MemoryIO();
    const failing: BrowseIO = Object.assign(Object.create(io), {
      entries: async () => Promise.reject(new Error('Dropbox is down')),
    });
    const budgets = createBudgets(tab(new Origin(io), failing));
    const problem = await budgets.start();
    expect(problem).toMatchObject({ kind: 'failed' });
    expect(budgets.opened().path).toBe('');
    expect(io.files.size).toBe(0);
  });

  it('writes nothing offline, and starts again once asked after', async () => {
    const io = new MemoryIO();
    const origin = new Origin(io);
    origin.online = false;
    const budgets = createBudgets(tab(origin));
    expect(await budgets.start()).toEqual({ kind: 'offline' });
    expect(io.files.size).toBe(0);
    origin.online = true;
    expect(await budgets.start()).toEqual({ kind: 'no-budget' });
    expect(io.files.size).toBe(0);
  });
});

describe('starting with nothing open, having asked for a budget', () => {
  /** What the landing page's button leads to: the starter budget, and the paths it was made at. */
  const asked = (language = 'en-US') => {
    const made: string[] = [];
    return {
      made,
      first: {
        budget: starterBudget(NEW_BUDGET_CHOICES.defaults, language),
        made: (path: string) => void made.push(path),
      },
    };
  };
  const groups = async (io: BrowseIO, path: string) => {
    const { entities } = await openFolder(io, path, { as: 'desktop' });
    const all = [...entities.values()] as unknown as {
      entityType: string;
      entityId: string;
      name: string;
      masterCategoryId?: string;
      sortableIndex: number;
      isTombstone?: boolean;
    }[];
    const sorted = (type: string) =>
      all.filter((e) => e.entityType === type && !e.isTombstone).sort((a, b) => a.sortableIndex - b.sortableIndex);
    return sorted('masterCategory')
      .filter((m) => m.entityId !== 'MasterCategory/__Hidden__')
      .map((m) => [
        m.name,
        sorted('category')
          .filter((c) => c.masterCategoryId === m.entityId)
          .map((c) => c.name),
      ]);
  };

  it('makes the starter budget with the demo’s categories and opens it, one desktop opens too', async () => {
    const io = new MemoryIO();
    const budgets = createBudgets(tab(new Origin(io)));
    const { made, first } = asked('en-GB');
    expect(await budgets.start(first)).toBeNull();
    const [found] = await findBudgets(io);
    expect(found?.name).toBe('Example Budget');
    expect(made).toEqual([found?.path]);
    expect(budgets.opened().path).toBe(found?.path);
    expect(budgets.opened().view()).toMatchObject({
      loaded: true,
      status: { kind: 'ok' },
      accounts: [],
      rules: 'nynab',
      currency: { locale: 'en_GB' },
    });
    expect((await openFolder(io, found!.path, { as: 'desktop' })).opens).toBe(true);
    expect(await groups(io, found!.path)).toEqual(STARTER_CATEGORIES);
    expect(await groups(demoIO(), DEMO_BUDGET)).toEqual(STARTER_CATEGORIES);
  });

  it('makes one budget when asked twice at once, in one tab or two', async () => {
    const io = new MemoryIO();
    const origin = new Origin(io);
    const one = createBudgets(tab(origin));
    const two = createBudgets(tab(origin));
    const { made, first } = asked();
    await Promise.all([one.start(first), one.start(first), two.start(first)]);
    expect((await findBudgets(io)).map((c) => c.name)).toEqual(['Example Budget']);
    expect(made).toHaveLength(1);
    expect(two.opened().path).toBe(one.opened().path);
  });

  it('opens the budget they have and makes none', async () => {
    const io = sampleBudget();
    const budgets = createBudgets(tab(new Origin(io)));
    const { made, first } = asked();
    expect(await budgets.start(first)).toBeNull();
    expect(budgets.opened().path).toBe(BUDGET);
    expect(made).toEqual([]);
    expect((await findBudgets(io)).map((c) => c.name)).toEqual(['Test']);
  });

  it('writes nothing when the folder can’t be read, or offline', async () => {
    const io = new MemoryIO();
    const failing: BrowseIO = Object.assign(Object.create(io), {
      entries: async () => Promise.reject(new Error('Dropbox is down')),
    });
    expect(await createBudgets(tab(new Origin(io), failing)).start(asked().first)).toMatchObject({ kind: 'failed' });
    const origin = new Origin(io);
    origin.online = false;
    expect(await createBudgets(tab(origin)).start(asked().first)).toEqual({ kind: 'offline' });
    expect(io.files.size).toBe(0);
  });

  it('is asked once: answered when a budget opens, so deleting the last one makes no other', () => {
    const starter = starterOf(new Origin(new MemoryIO()).settings);
    starter.ask(true);
    starter.made('/YNAB/My Budget~1.ynab4');
    expect([starter.asked(), starter.isNew('/YNAB/My Budget~1.ynab4'), starter.isNew('')]).toEqual([
      false,
      true,
      false,
    ]);
    starter.closeNotice();
    expect(starter.isNew('/YNAB/My Budget~1.ynab4')).toBe(false);
    starter.ask(true);
    starter.answered();
    expect(starter.asked()).toBe(false);
  });
});
