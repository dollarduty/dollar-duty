// `duty undo` over random histories of two devices on one budget folder: it never takes back what the other device wrote
// since, a refused undo changes nothing, and with no other device's writes everything undone is the budget as it was. The
// app's own undo has the same properties in test/budget/history.test.ts. Temp copies of the Two fixture only.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createNodeEnv } from '../../src/adapters/node';
import type { AgentContext } from '../../src/engine/agent';
import { assign, moveMoney } from '../../src/engine/agent/budget-write';
import { readSidecar } from '../../src/engine/agent/sidecar';
import { categorize, editTransaction } from '../../src/engine/agent/transactions-write';
import { undo } from '../../src/engine/agent/undo';
import { createBudgets } from '../../src/engine/budget/session';
import { runs } from '../support/runs';
import { BUDGET, setUpAgent } from './helpers';

const TRANSACTIONS = ['B13F0982-D522-7D85-3B9E-4EC57057F0D7', 'ACF23E05-2A07-468A-7153-4EC57069EB1B'];
const CATEGORIES = ['Groceries', 'Fuel', 'Restaurants'];
// What each device categorizes to: never the same, since undo compares values. A transaction the other device moved away
// and back to what `duty` set holds what `duty` wrote, so undoing that is allowed (src/engine/budget/changes/log.ts).
const MINE = ['Fuel', 'Restaurants'];
const THEIRS = ['Groceries', 'none'];
const MONTH = '2025-11';

type Op =
  | { t: 'amount' | 'memo'; tx: number }
  | { t: 'category'; tx: number; to: number }
  | { t: 'assign'; c: number }
  | { t: 'move'; c: number; to: number };
const tx = fc.nat(TRANSACTIONS.length - 1);
const c = fc.nat(CATEGORIES.length - 1);
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ t: fc.constantFrom('amount' as const, 'memo' as const), tx }),
  fc.record({ t: fc.constant('category' as const), tx, to: fc.nat(1) }),
  fc.record({ t: fc.constant('assign' as const), c }),
  fc.record({ t: fc.constant('move' as const), c, to: fc.nat(CATEGORIES.length - 2) }),
);

async function otherDevice(root: string, work: string): Promise<AgentContext> {
  const { env } = createNodeEnv({ state: join(work, 'other-state.json'), folder: root });
  const budgets = createBudgets(env);
  return {
    budget: await budgets.open(BUDGET),
    io: env.folder,
    watch: budgets.watch,
    now: () => new Date().toISOString(),
  };
}

/** Every value the operations can change, by cell. */
function cells(ctx: AgentContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, record] of ctx.budget.ledger().records()) {
    const e = record.held();
    if (TRANSACTIONS.includes(id)) {
      for (const f of ['amount', 'memo', 'categoryId']) out[`${id}.${f}`] = e[f] || null;
    } else if (e.entityType === 'monthlyCategoryBudget' && Number(e.budgeted ?? 0) !== 0)
      out[`${id}.budgeted`] = e.budgeted;
  }
  return out;
}

/** Runs `op` as its own `duty` command would, syncing first, and gives the cells it changed. `n` is a value used once. */
async function write(ctx: AgentContext, op: Op, n: number, categoriesTo = MINE): Promise<Record<string, unknown>> {
  await ctx.budget.sync();
  const before = cells(ctx);
  if (op.t === 'assign') await assign(ctx, { month: MONTH, category: CATEGORIES[op.c], amount: String(n) });
  else if (op.t === 'move')
    // Never to itself: the target is one of the other categories.
    await moveMoney(ctx, {
      month: MONTH,
      from: CATEGORIES[op.c],
      to: CATEGORIES[(op.c + 1 + op.to) % CATEGORIES.length],
      amount: String(n),
    });
  else if (op.t === 'category') await categorize(ctx, { ids: [TRANSACTIONS[op.tx]], category: categoriesTo[op.to] });
  else
    await editTransaction(ctx, {
      id: TRANSACTIONS[op.tx],
      fields: op.t === 'amount' ? { amount: `-${n}` } : { memo: `memo ${n}` },
    });
  return Object.fromEntries(Object.entries(cells(ctx)).filter(([k, v]) => v !== before[k]));
}

/** Undoes every batch, newest first, going on past a refused one, and says how many were done and refused. */
async function undoAll(ctx: AgentContext): Promise<{ done: number; refused: number }> {
  await ctx.budget.sync();
  let done = 0;
  let refused = 0;
  for (const batch of (await readSidecar(ctx)).undo) {
    const before = cells(ctx);
    try {
      await undo(ctx, { batch: batch.id });
      done++;
    } catch (e) {
      expect(String(e)).toMatch(/changed since/);
      expect(cells(ctx), 'a refused undo changes nothing').toEqual(before);
      refused++;
    }
  }
  return { done, refused };
}

describe('duty undo, over random histories', () => {
  it('never takes back what another device wrote since', async () => {
    let refusals = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ mine: fc.boolean(), op: opArb }), { minLength: 2, maxLength: 8 }),
        async (steps) => {
          const { ctx, root, work } = await setUpAgent();
          try {
            const other = await otherDevice(root, work);
            // By cell, what it may hold at the end: the other device's last value, or one of ours written after it.
            const allowed = new Map<string, unknown[]>();
            let n = 1000;
            // Always one write of ours that the other device then changes, so every history has something to refuse.
            const all = [
              ...steps,
              { mine: true, op: { t: 'amount', tx: 0 } as Op },
              { mine: false, op: { t: 'memo', tx: 0 } as Op },
            ];
            for (const { mine, op } of all)
              for (const [cell, value] of Object.entries(
                await (mine ? write(ctx, op, n++) : write(other, op, n++, THEIRS)),
              )) {
                if (!mine) allowed.set(cell, [value]);
                else allowed.get(cell)?.push(value);
              }
            refusals += (await undoAll(ctx)).refused;
            await other.budget.sync();
            for (const device of [ctx, other]) {
              const after = cells(device);
              for (const [cell, values] of allowed) expect(values, cell).toContain(after[cell]);
            }
          } finally {
            rmSync(work, { recursive: true, force: true });
          }
        },
      ),
      { numRuns: runs(100) },
    );
    expect(refusals).toBeGreaterThan(0);
  }, 600_000);

  it('gives back the budget as it was when no other device wrote', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { minLength: 1, maxLength: 8 }), async (ops) => {
        const { ctx, work } = await setUpAgent();
        try {
          const start = cells(ctx);
          let n = 1000;
          for (const op of ops) await write(ctx, op, n++);
          expect((await undoAll(ctx)).refused).toBe(0);
          expect(cells(ctx)).toEqual(start);
        } finally {
          rmSync(work, { recursive: true, force: true });
        }
      }),
      { numRuns: runs(100) },
    );
  }, 600_000);
});
