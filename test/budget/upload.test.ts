// One sync of a budget: it runs under the sync lock, sends what waits, and leaves the budget's status saying how it went.
// A sign-out meanwhile leaves no status, and nothing it would have written goes back to the phone.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { budgetKeys } from '../../src/engine/budget/session/journal';
import { createStatuses } from '../../src/engine/budget/session/statuses';
import { upload } from '../../src/engine/budget/session/upload';
import { memoryKeyValue } from '../../src/engine/kv';

const { sent } = vi.hoisted(() => ({ sent: vi.fn() }));
vi.mock('../../src/engine/budget/session/send', () => ({ send: sent }));

const AT = '/YNAB/Home~11111111.ynab4';

function setup() {
  const state = { online: true, generation: 0 };
  const emit = vi.fn();
  const statuses = createStatuses(emit);
  const exclusive = vi.fn((fn: () => Promise<unknown>) => fn());
  const env = {
    journal: memoryKeyValue(),
    network: { online: () => state.online },
    exclusive,
  };
  const deps = {
    env: env as never,
    key: budgetKeys(),
    statuses,
    generation: () => state.generation,
    emit,
    sendPorts: {} as never,
  };
  return { state, emit, statuses, exclusive, deps };
}

describe('a sync of one budget', () => {
  beforeEach(() => {
    sent.mockReset();
  });

  it('when the phone is offline, says so without taking the sync lock', async () => {
    const { state, statuses, exclusive, deps } = setup();
    state.online = false;
    await upload(AT, deps);
    expect(statuses.get(AT)).toEqual({ kind: 'error', problem: { kind: 'offline' } });
    expect(exclusive).not.toHaveBeenCalled();
  });

  it('a sync that drains what waits says it is ok, and tells the watchers with the receipts it got', async () => {
    const { statuses, emit, deps } = setup();
    const receipts = [{ kind: 'undone', entry: 'e1' }];
    sent.mockResolvedValue({ drained: true, receipts });
    await upload(AT, deps);
    expect(statuses.get(AT)).toEqual({ kind: 'ok', problem: null });
    expect(emit).toHaveBeenLastCalledWith(AT, receipts);
  });

  it('a sync that leaves something waiting says it is still waiting', async () => {
    const { statuses, deps } = setup();
    sent.mockResolvedValue({ drained: false, receipts: [] });
    await upload(AT, deps);
    expect(statuses.get(AT)).toEqual({ kind: 'error', problem: { kind: 'still-waiting' } });
  });

  it('a sync that throws says it failed, with the reason', async () => {
    const { statuses, emit, deps } = setup();
    sent.mockRejectedValue(new Error('Dropbox is busy'));
    await upload(AT, deps);
    expect(statuses.get(AT)).toEqual({ kind: 'error', problem: { kind: 'failed', reason: 'Dropbox is busy' } });
    expect(emit).toHaveBeenLastCalledWith(AT, []);
  });

  it('a sign-out during the send leaves no status for the budget', async () => {
    const { state, statuses, deps } = setup();
    sent.mockImplementation(async (_at: string, stillSignedIn: () => void) => {
      state.generation++;
      stillSignedIn();
      return { drained: true, receipts: [] };
    });
    await upload(AT, deps);
    expect(statuses.get(AT)).toBeUndefined();
  });
});
