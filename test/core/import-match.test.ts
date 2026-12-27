import { describe, expect, it, test } from 'vitest';
import {
  matchInAccount,
  matchOtherSide,
  type ImportedRow,
  type MatchCandidate,
} from '../../src/engine/core/import-match';

const row = (fields: Partial<ImportedRow> = {}): ImportedRow => ({
  date: '2026-03-15',
  amount: -20,
  payee: 'Shop',
  checkNumber: null,
  ...fields,
});

const candidate = (fields: Partial<MatchCandidate> = {}): MatchCandidate => ({
  id: 'a',
  date: '2026-03-15',
  amount: -20,
  payee: 'Shop',
  checkNumber: null,
  origin: 'hand',
  hasImportId: false,
  hasBankId: false,
  isMatchedPair: false,
  isSplit: false,
  isSplitTransferSide: false,
  isTransfer: false,
  holdsTransfer: false,
  ...fields,
});

const match = (r: ImportedRow, candidates: MatchCandidate[], { ofx = false, used = [] as string[] } = {}) =>
  matchInAccount(r, candidates, { ofx, used: new Set(used) });

describe('what can match in the same account', () => {
  const matches = (fields: Partial<MatchCandidate>, r = row(), options = {}) =>
    match(r, [candidate(fields)], options) === 'a';

  it('needs the same amount, to a thousandth', () => {
    expect(matches({ amount: 0.3 }, row({ amount: 0.1 + 0.2 }))).toBe(true);
    expect(matches({ amount: -20.001 })).toBe(false);
    expect(matches({ amount: 20 })).toBe(false);
  });

  test.each([
    ['2026-03-05', null, true],
    ['2026-03-25', null, true],
    ['2026-03-04', null, false],
    ['2026-03-26', null, false],
    ['2026-01-14', '7', true],
    ['2026-01-13', '7', false],
    ['2026-05-14', '7', true],
    ['2026-05-15', '7', false],
    ['2026-03-04', '8', false],
  ])('dated %s with check number %s: %s', (date, checkNumber, expected) => {
    expect(matches({ date, checkNumber }, row({ checkNumber: '007' }))).toBe(expected);
  });

  it("leaves out what is used, matched, split, or the far side of a split's transfer", () => {
    expect(matches({}, row(), { used: ['b'] })).toBe(true);
    expect(matches({}, row(), { used: ['a'] })).toBe(false);
    expect(matches({ isMatchedPair: true })).toBe(false);
    expect(matches({ isSplit: true })).toBe(false);
    expect(matches({ isSplitTransferSide: true })).toBe(false);
  });

  it('allows an ordinary transfer', () => {
    expect(matches({ isTransfer: true })).toBe(true);
  });

  // Origin, import id, bank id: whether it matches in any file, and in an OFX one.
  test.each([
    ['hand', false, false, true, true],
    ['hand', true, false, true, true],
    ['phone', false, false, true, true],
    ['phone', true, false, false, false],
    ['bank', false, true, true, true],
    ['bank', false, false, false, true],
    ['bank', true, false, false, false],
    ['bank', true, true, false, false],
  ] as const)('%s, import id %s, bank id %s: %s, and %s for OFX', (origin, hasImportId, hasBankId, any, ofx) => {
    expect(matches({ origin, hasImportId, hasBankId })).toBe(any);
    expect(matches({ origin, hasImportId, hasBankId }, row(), { ofx: true })).toBe(ofx);
  });
});

describe('check numbers', () => {
  const far = '2026-02-01';
  test.each([
    ['7', '007', true],
    [' 7 ', '+7', true],
    ['7.00', '7', true],
    ['-7', '7', false],
    ['0', '-0.0', true],
    ['7', '70', false],
    ['x7', 'x7', false],
    ['7a', '7', false],
    ['1e2', '100', false],
    ['', '', false],
    [' ', ' ', false],
    ['.', '.', false],
    [null, null, false],
    ['12345678901234567890', '12345678901234567891', false],
  ])('%j and %j agree: %s', (a, b, agree) => {
    expect(match(row({ checkNumber: a }), [candidate({ date: far, checkNumber: b })])).toBe(agree ? 'a' : null);
  });
});

describe('choosing between several', () => {
  it('gives null for none', () => {
    expect(match(row(), [])).toBeNull();
  });

  it('takes the same check number over a nearer date', () => {
    const near = candidate({ id: 'near' });
    const check = candidate({ id: 'check', date: '2026-02-01', payee: null, checkNumber: '12' });
    expect(match(row({ checkNumber: '0012' }), [check, near])).toBe('check');
    expect(match(row({ checkNumber: '13' }), [check, near])).toBe('near');
  });

  it('goes by payee, not date, between equal check numbers', () => {
    const near = candidate({ id: 'near', payee: 'Other', checkNumber: '12' });
    const named = candidate({ id: 'named', date: '2026-02-01', checkNumber: '12' });
    expect(match(row({ checkNumber: '12' }), [named, near])).toBe('named');
  });

  it('takes the nearest date over the nearest payee, before or after alike', () => {
    const later = candidate({ id: 'later', date: '2026-03-17', payee: 'Other' });
    const earlier = candidate({ id: 'earlier', date: '2026-03-13' });
    const further = candidate({ id: 'further', date: '2026-03-12' });
    expect(match(row(), [later, further])).toBe('later');
    expect(match(row(), [earlier, later, further])).toBe('earlier');
  });

  test.each([
    ['fewer letters changed', 'Shop', 'Shops', 'Stops'],
    ['two letters swapped counting as two', 'Shop', 'Shoe', 'Shpo'],
    ['case as a difference', 'Shop', 'Shoe', 'SHOP'],
    ['any payee over none', 'Shop', 'Quite another name', null],
  ])('goes by %s', (_, payee, nearer, further) => {
    const a = candidate({ id: 'nearer', payee: nearer });
    const b = candidate({ id: 'further', payee: further });
    expect(match(row({ payee }), [a, b])).toBe('nearer');
    expect(match(row({ payee }), [b, a])).toBe('nearer');
  });

  it('takes the last when all is equal, with payees or without', () => {
    expect(match(row(), [candidate({ id: 'first' }), candidate({ id: 'last' })])).toBe('last');
    expect(match(row(), [candidate({ id: 'first', payee: null }), candidate({ id: 'last', payee: null })])).toBe(
      'last',
    );
  });
});

describe('the other side of a transfer', () => {
  const side = (fields: Partial<MatchCandidate> = {}) => candidate({ amount: 20, origin: 'bank', ...fields });
  const other = (candidates: MatchCandidate[], r = row(), used: string[] = []) =>
    matchOtherSide(r, candidates, new Set(used));

  it('is an import of the opposite amount, whatever its ids', () => {
    expect(other([side()])).toBe('a');
    expect(other([side({ origin: 'phone', hasImportId: true, hasBankId: true })])).toBe('a');
    expect(other([side({ amount: 0.3 })], row({ amount: -(0.1 + 0.2) }))).toBe('a');
    expect(other([side({ amount: -20 })])).toBeNull();
    expect(other([side({ origin: 'hand' })])).toBeNull();
  });

  it('is not used, matched, a transfer, or holding one', () => {
    expect(other([side()], row(), ['a'])).toBeNull();
    expect(other([side({ isMatchedPair: true })])).toBeNull();
    expect(other([side({ isTransfer: true })])).toBeNull();
    expect(other([side({ holdsTransfer: true })])).toBeNull();
  });

  it('is at most 10 days apart, or 60 with the same check number', () => {
    expect(other([side({ date: '2026-03-25' })])).toBe('a');
    expect(other([side({ date: '2026-03-26' })])).toBeNull();
    expect(other([side({ date: '2026-05-14', checkNumber: '7' })], row({ checkNumber: '07' }))).toBe('a');
    expect(other([side({ date: '2026-05-15', checkNumber: '7' })], row({ checkNumber: '07' }))).toBeNull();
  });

  it('is the nearest in date, then the first, whatever the check number or payee', () => {
    const near = [side({ id: 'first', date: '2026-03-14', payee: null }), side({ id: 'second', date: '2026-03-16' })];
    const checked = side({ id: 'checked', date: '2026-03-10', checkNumber: '7' });
    expect(other([checked, ...near], row({ checkNumber: '7' }))).toBe('first');
  });
});

it('looks through a large account quickly', () => {
  const account = Array.from({ length: 20_000 }, (_, i) => candidate({ id: String(i), amount: -i }));
  const started = performance.now();
  for (let i = 0; i < 2_000; i++) expect(match(row({ amount: -i }), account)).toBe(String(i));
  expect(performance.now() - started).toBeLessThan(5_000);
});
