// A change this phone saved can lose to a concurrent change desktop made: the import detects the conflict, and the phone
// says so once, as a receipt, instead of silently showing desktop's version. The next sync must not say it again.
import { describe, expect, it } from 'vitest';
import { createBudget } from '../support/one-budget';
import { type MemoryIO, openFolder } from '../../src/engine/sync';
import { BUDGET, DESKTOP } from '../support/fixture';
import { Origin } from '../support/origin';
import { listen } from '../support/receipts';
import { DINING, desktopVersion, sampleBudget } from '../support/sample-budget';

// A digit device (this app's default, 0..9) sorts before desktop's A and so wins a concurrent change outright (vv.ts
// compareDeviceIds, as desktop decides it). The phone here holds a letter after A, as a device kept from before does, so it loses.
const onLetters = (origin: Origin) => ({ ...origin.tab(), digitIds: () => false });

const coffee = {
  accountId: 'CHK',
  transferAccountId: null,
  date: '2026-10-15',
  amount: -50,
  payee: { id: null, name: 'Corner Cafe' },
  categoryId: DINING,
  memo: 'coffee',
  cleared: false,
  flag: null,
};

/**
 * Desktop edits `entityId` at the same time as the phone, from knowledge that has not seen the phone's change. `seen`
 * is the entity as desktop has it, when that is from before a change of the phone's to it.
 */
async function desktopEditsConcurrently(
  io: MemoryIO,
  entityId: string,
  patch: Record<string, unknown>,
  seen?: Record<string, unknown>,
) {
  const full = seen ?? (await openFolder(io, BUDGET, { as: 'phone' })).entities.get(entityId)!;
  const {
    entityVersion: _ev,
    madeWithKnowledge: _mwk,
    isResolvedConflict: _irc,
    ...rest
  } = full as Record<string, unknown>;
  const v = desktopVersion();
  io.files.set(
    `${DESKTOP}/A-${v}_A-${v + 1}.ydiff`,
    JSON.stringify({
      shortDeviceId: 'A',
      startVersion: `A-${v}`,
      endVersion: `A-${v + 1}`,
      items: [{ ...rest, ...patch, entityVersion: `A-${v + 1}` }],
    }),
  );
}

describe('a change this phone saved that lost to desktop', () => {
  it('is said once, and not again', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budget = createBudget(onLetters(origin));
    budget.open(BUDGET);
    await budget.sync();

    budget.change({ add: coffee });
    const txId = budget.view().unsent[0].id;
    await budget.sync();
    expect(budget.view().waiting).toBe(0);

    await desktopEditsConcurrently(io, txId, { memo: 'desktop' });
    const receipts = listen(budget);
    await budget.sync();
    expect(receipts.all).toEqual([{ kind: 'change-lost', count: 1 }]);
    expect(
      budget
        .view()
        .accounts.find((a) => a.id === 'CHK')!
        .transactions.find((t) => t.id === txId)!.memo,
    ).toBe('desktop');

    receipts.all.length = 0;
    await budget.sync();
    expect(receipts.all).toEqual([]);
  });

  it('a schedule edit is sent again on top of desktop entering it, keeping desktop’s move of the date', async () => {
    const io = sampleBudget();
    const origin = new Origin(io);
    const budget = createBudget(onLetters(origin));
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ addSchedule: { ...coffee, date: '2026-12-15', frequency: 'Monthly' } });
    await budget.sync();
    const scheduleOf = async () =>
      [...(await openFolder(io, BUDGET, { as: 'phone' })).entities.values()].find(
        (e) => e.entityType === 'scheduledTransaction',
      )!;
    const before = await scheduleOf();
    const id = before.entityId;

    // The phone changes the amount and sends it; desktop, not having seen it, enters December's and moves the date on.
    budget.change({ editSchedule: id, set: { amount: -60, memo: 'latte' } });
    await budget.sync();
    await desktopEditsConcurrently(io, id, { date: '2027-01-15' }, before);
    const receipts = listen(budget);
    await budget.sync();
    expect(receipts.all).toEqual([{ kind: 'change-reapplied', count: 1 }]);
    expect(await scheduleOf()).toMatchObject({ date: '2027-01-15', amount: -60, memo: 'latte' });
    expect(budget.view().waiting).toBe(0);

    receipts.all.length = 0;
    await budget.sync();
    expect(receipts.all).toEqual([]);
  });

  it('a schedule edit desktop changed the same field of stays as desktop has it', async () => {
    const io = sampleBudget();
    const budget = createBudget(onLetters(new Origin(io)));
    budget.open(BUDGET);
    await budget.sync();
    budget.change({ addSchedule: { ...coffee, date: '2026-12-15', frequency: 'Monthly' } });
    await budget.sync();
    const scheduleOf = async () =>
      [...(await openFolder(io, BUDGET, { as: 'phone' })).entities.values()].find(
        (e) => e.entityType === 'scheduledTransaction',
      )!;
    const before = await scheduleOf();
    const id = before.entityId;
    budget.change({ editSchedule: id, set: { amount: -60 } });
    await budget.sync();
    await desktopEditsConcurrently(io, id, { amount: -70 }, before);
    const receipts = listen(budget);
    await budget.sync();
    expect(receipts.all).toEqual([{ kind: 'change-lost', count: 1 }]);
    expect((await scheduleOf()).amount).toBe(-70);
  });
});
