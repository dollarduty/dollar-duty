import { beforeEach, describe, expect, it } from 'vitest';
import { blankRow } from '../../src/desktop/model/register';
import {
  redone,
  rememberAdd,
  resetUndoneAdds,
  stillReopened,
  takeReopen,
  undone,
} from '../../src/desktop/model/undone-add';

const row = { ...blankRow('acct-1', '2026-12-01'), memo: 'Groceries', outflow: '12.50' };

describe('undoing a transaction added from the register reopens its row', () => {
  beforeEach(resetUndoneAdds);

  it('reopens the row as typed, on the register it came from, once', () => {
    rememberAdd('E1', { row, page: 'acct-1' });
    expect(undone('E1')?.row).toEqual(row);
    expect(takeReopen('all')).toBeNull();
    expect(takeReopen('acct-1')).toEqual({ row, page: 'acct-1', entry: 'E1' });
    expect(takeReopen('acct-1')).toBeNull();
    expect(stillReopened('E1')).toBe(true);
  });

  it('undo, redo, undo again reopens the row again', () => {
    rememberAdd('E1', { row, page: 'acct-1' });
    undone('E1');
    takeReopen('acct-1');
    redone('E1');
    expect(undone('E1')?.row).toEqual(row);
    expect(takeReopen('acct-1')?.entry).toBe('E1');
  });

  it('undoing something that was not a register add reopens nothing', () => {
    expect(undone('other')).toBeNull();
    expect(takeReopen('acct-1')).toBeNull();
  });

  it('redo closes the reopened draft', () => {
    rememberAdd('E1', { row, page: 'acct-1' });
    undone('E1');
    takeReopen('acct-1');
    redone('E1');
    expect(stillReopened('E1')).toBe(false);
  });
});
