// Category, group and month notes in what `categories`, `budget` and `goals` give, as text and as JSON.
import { describe, expect, it } from 'vitest';
import { hideCategory } from '../../src/engine/agent/categories-write';
import { budget, categories } from '../../src/engine/agent/read';
import { goals } from '../../src/engine/agent/reports';
import { setTarget } from '../../src/engine/agent/targets-write';
import { setUpAgent } from './helpers';

const GROCERIES = 'A16';
const EVERYDAY = 'A15';
const OWN = 'Weekly shop\nand the bakery';

async function withNotes() {
  const setup = await setUpAgent();
  const { open } = setup;
  open.change({ categoryNote: GROCERIES, note: OWN });
  open.change({ categoryNote: EVERYDAY, note: 'Day to day' });
  open.change({ note: 'Guests are coming', month: '2025-11', categoryId: GROCERIES });
  open.change({ note: 'A quiet month', month: '2025-11', categoryId: null });
  return setup;
}

const byId = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id);

/** The line printed straight under the first line that starts with `start`. */
const under = (text: string, start: string) => {
  const lines = text.split('\n');
  return lines[lines.findIndex((l) => l.startsWith(start)) + 1];
};

describe('notes in agent reads', () => {
  it('gives categories and groups their own note, not a month note', async () => {
    const { ctx } = await withNotes();
    const result = categories(ctx);
    expect(byId(result.categories, GROCERIES)?.note).toBe(OWN);
    expect(byId(result.groups, EVERYDAY)?.note).toBe('Day to day');
    expect(byId(byId(result.groups, EVERYDAY)?.categories ?? [], GROCERIES)?.note).toBe(OWN);
    expect(under(result.summary, '  Groceries')).toBe('    note: Weekly shop and the bakery');
    expect(under(result.summary, 'Everyday Expenses')).toBe('    note: Day to day');
    expect(JSON.stringify(result)).not.toContain('Guests are coming');
  });

  it("keeps a month's notes apart from own notes, and in their own month", async () => {
    const { ctx } = await withNotes();
    const nov = budget(ctx, { month: '2025-11' });
    const both = { note: OWN, monthNote: 'Guests are coming' };
    expect(nov.note).toBe('A quiet month');
    expect(byId(nov.categories, GROCERIES)).toMatchObject(both);
    expect(byId(byId(nov.groups, EVERYDAY)?.categories ?? [], GROCERIES)).toMatchObject(both);
    expect(byId(nov.groups, EVERYDAY)?.note).toBe('Day to day');
    expect(under(nov.summary, '2025-11')).toBe('    note for 2025-11: A quiet month');
    expect(under(nov.summary, 'Everyday Expenses')).toBe('    note: Day to day');
    expect(under(nov.summary, '  Groceries')).toBe('    note: Weekly shop and the bakery');
    expect(under(nov.summary, '    note: Weekly shop')).toBe('    note for 2025-11: Guests are coming');

    const oct = budget(ctx, { month: '2025-10' });
    expect(oct).not.toHaveProperty('note');
    expect(byId(oct.categories, GROCERIES)).not.toHaveProperty('monthNote');
    expect(byId(oct.categories, GROCERIES)?.note).toBe(OWN);
    expect(oct.summary).not.toContain('note for');
  });

  it("gives a hidden category's notes", async () => {
    const { ctx } = await withNotes();
    await hideCategory(ctx, { category: GROCERIES });
    const listed = categories(ctx);
    expect(byId(listed.categories, GROCERIES)).toMatchObject({ hidden: true, note: OWN });
    expect(under(listed.summary, '  Everyday Expenses: Groceries')).toBe('    note: Weekly shop and the bakery');
    const nov = budget(ctx, { month: '2025-11' });
    expect(byId(nov.categories, GROCERIES)).toMatchObject({
      group: 'Hidden Categories',
      note: OWN,
      monthNote: 'Guests are coming',
    });
    expect(under(nov.summary, '  Everyday Expenses: Groceries')).toBe('    note: Weekly shop and the bakery');
  });

  it('gives a goal its category note, and leaves the goals text alone', async () => {
    const { ctx } = await withNotes();
    await setTarget(ctx, { category: GROCERIES, amount: '500', every: 'month' });
    const result = goals(ctx);
    expect(result.goals.find((g) => g.categoryId === GROCERIES)?.note).toBe(OWN);
    expect(result.summary).not.toContain('bakery');
  });

  it('adds no note key or line where there is none', async () => {
    const { ctx } = await setUpAgent();
    await setTarget(ctx, { category: GROCERIES, amount: '500', every: 'month' });
    for (const result of [categories(ctx), budget(ctx, { month: '2025-11' }), goals(ctx)]) {
      expect(JSON.stringify(result)).not.toMatch(/"(note|monthNote)":/);
      expect(result.summary).not.toMatch(/note( for [\d-]+)?:/);
    }
  });
});
