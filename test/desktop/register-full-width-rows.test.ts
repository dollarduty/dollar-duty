
import { describe, expect, it } from 'vitest';
import { DEFAULT } from '../../src/desktop/accounts/columns';
import { registerColumns } from '../../src/desktop/accounts/SplitLines';

const none = { flag: false, cleared: false, check: false, memo: false, balance: false, reconciled: false };

describe('a full-width register row', () => {
  it('spans the seven columns every register has, and each optional one shown', () => {
    expect(registerColumns(false, none)).toBe(7);
    expect(registerColumns(false, DEFAULT)).toBe(10); // + Flag, Memo, Cleared
    expect(registerColumns(true, { ...none, flag: true, cleared: true, check: true, memo: true, balance: true })).toBe(13);
  });
});
