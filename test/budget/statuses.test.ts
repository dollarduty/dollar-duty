// The status each budget on this phone last had: setting one tells the watchers of that budget, forgetting one tells nobody.
import { describe, expect, it, vi } from 'vitest';
import { createStatuses } from '../../src/engine/budget/session/statuses';

const ok = { kind: 'ok', problem: null } as const;
const failed = { kind: 'error', problem: { kind: 'offline' } } as const;

describe('the statuses of the budgets on this phone', () => {
  it('keeps the status set for a budget and tells the watchers of that budget', () => {
    const emit = vi.fn();
    const statuses = createStatuses(emit);
    statuses.set('/A', ok);
    expect(statuses.get('/A')).toEqual(ok);
    expect(emit).toHaveBeenCalledWith('/A');
  });

  it('keeps each budget’s status apart', () => {
    const statuses = createStatuses(vi.fn());
    statuses.set('/A', ok);
    statuses.set('/B', failed);
    expect(statuses.get('/A')).toEqual(ok);
    expect(statuses.get('/B')).toEqual(failed);
    expect([...statuses.all().keys()]).toEqual(['/A', '/B']);
  });

  it('delete and clear forget statuses without telling anyone', () => {
    const emit = vi.fn();
    const statuses = createStatuses(emit);
    statuses.set('/A', ok);
    statuses.set('/B', failed);
    emit.mockClear();

    statuses.delete('/A');
    expect(statuses.get('/A')).toBeUndefined();
    expect(emit).not.toHaveBeenCalled();

    statuses.clear();
    expect(statuses.get('/B')).toBeUndefined();
    expect(emit).not.toHaveBeenCalled();
  });
});
