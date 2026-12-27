// @vitest-environment happy-dom
// The budgets the stories draw (src/ui/fixtures) must be what they say: a set that stopped applying would leave every story
// built on it showing the plain demo budget, passing while it tests nothing. Each set is read back through the engine.
import '../support/dom';
import { describe, expect, it } from 'vitest';
import { adversarialPhone, emptyPhone, SETS } from '../../src/ui/fixtures/adversarial';
import { demoBudgets, ready, SYNC_STATES, withStatus } from '../../src/ui/fixtures/demo';
import { GENERATED } from '../../src/ui/fixtures/generated';

const march = (v: ReturnType<ReturnType<Awaited<ReturnType<typeof demoBudgets>>['opened']>['view']>) =>
  v.months.find((m) => m.month === v.today.slice(0, 7));

describe('story fixtures', () => {
  it('the demo budget opens synced', async () => {
    const v = (await ready(demoBudgets())).opened().view();
    expect(v.loaded).toBe(true);
    expect(v.status.kind).toBe('ok');
    expect(v.accounts.map((a) => a.name)).toContain('Checking');
  });

  it('a sync state changes the status and nothing else', async () => {
    const budgets = await ready(demoBudgets());
    const shown = withStatus(budgets, SYNC_STATES.offline);
    const [real, faked] = [budgets.opened().view(), shown.opened().view()];
    expect(faked.status).toEqual(SYNC_STATES.offline);
    expect({ ...faked, status: null }).toEqual({ ...real, status: null });
    expect(shown.opened().view()).toBe(faked);
  });

  it('overspent, huge and cent land in this month', async () => {
    const { budgets } = await adversarialPhone(SETS.overspent, SETS.huge, SETS.cent);
    const v = budgets.opened().view();
    const ids = new Set(v.activity.map((t) => t.id));
    for (const id of ['ADV-OVER-1', 'ADV-CENT-IN', 'ADV-CENT-OUT']) expect(ids).toContain(id);
    expect(march(v)?.income).toBeGreaterThan(9_999_999_999);
  });

  it.each([
    ['kwd', '540.000'],
    ['jpy', '¥540'],
    ['inr', '₹540.00'],
  ] as const)('%s writes money in its currency', async (set, text) => {
    const { budgets } = await adversarialPhone(SETS[set]);
    expect(budgets.opened().view().currency.format(540)).toContain(text);
  });

  it('long names and forty more accounts', async () => {
    const { budgets } = await adversarialPhone(SETS.longNames, SETS.manyAccounts);
    const v = budgets.opened().view();
    expect(v.accounts.length).toBeGreaterThanOrEqual(43);
    expect(Math.max(...v.accounts.map((a) => a.name.length))).toBeGreaterThan(80);
    expect(Math.max(...v.payees.map((p) => p.name.length))).toBeGreaterThan(80);
  });

  it('the empty budget is a new one, with nothing in it', async () => {
    const { budgets } = await emptyPhone();
    const v = budgets.opened().view();
    expect(v.name).toBe('Fresh Start');
    expect(v.accounts).toEqual([]);
    expect(v.activity).toEqual([]);
  });

  describe('generated budgets (fixtures/generated.ts)', () => {
    const thisMonth = <M extends { month: string }>(v: { months: M[]; today: string }) =>
      v.months.find((m) => m.month === v.today.slice(0, 7));

    it('limits: the largest amount either way, and a single cent', async () => {
      const v = (await adversarialPhone(GENERATED.limits)).budgets.opened().view();
      const amounts = v.accounts
        .flatMap((a) => a.transactions)
        .filter((t) => t.id.startsWith('GEN-LIM'))
        .map((t) => Math.abs(t.amount));
      expect(amounts.length).toBeGreaterThan(5);
      expect(Math.max(...amounts)).toBeGreaterThan(1_000_000_000);
    });

    it('half cents: amounts a tenth of a cent off a cent', async () => {
      const v = (await adversarialPhone(GENERATED.halfCents)).budgets.opened().view();
      const raw = v.accounts.flatMap((a) => a.transactions).filter((t) => t.id.startsWith('GEN-HALF'));
      expect(raw.length).toBeGreaterThan(5);
    });

    it('long names: categories and a payee past 80 characters', async () => {
      const v = (await adversarialPhone(GENERATED.longNames)).budgets.opened().view();
      const long = v.categories.filter((c) => c.id.startsWith('GEN-LONG'));
      expect(long).toHaveLength(10);
      expect(Math.min(...long.map((c) => c.name.length))).toBeGreaterThanOrEqual(80);
      expect(Math.max(...v.payees.map((p) => p.name.length))).toBeGreaterThanOrEqual(80);
    });

    it('many categories: more than 500, with money in some', async () => {
      const v = (await adversarialPhone(GENERATED.manyCategories)).budgets.opened().view();
      expect(v.categories.filter((c) => c.id.startsWith('GEN-MANY')).length).toBe(520);
      const m = thisMonth(v);
      expect(
        Object.entries(m?.categories ?? {}).filter(([id, c]) => id.startsWith('GEN-MANY') && (c[0] || c[1])).length,
      ).toBeGreaterThan(20);
    });

    it('year boundary: money in December and in January', async () => {
      const v = (await adversarialPhone(GENERATED.yearBoundary)).budgets.opened().view();
      // The nearest New Year gone by, or in December the one coming (generated.ts yearBoundary).
      const year = Number(v.today.slice(0, 4)) - (v.today.slice(5, 7) === '12' ? 0 : 1);
      for (const month of [`${year}-12`, `${year + 1}-01`])
        expect(v.months.find((m) => m.month === month)?.categories.A18?.[0]).toBe(750);
    });
  });
});
