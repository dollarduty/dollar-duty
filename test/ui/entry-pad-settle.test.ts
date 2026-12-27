// Closing the phone entry sheet's number pad without pressing '=' settles a typed sum, as '=' would:
// Done after "100+20" leaves 120.00, and so does a tap on another field.
import { describe, expect, it } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { typedSum } from '../../src/engine/edit';
import { applyTillKey } from '../../src/ui/kit/keys';
import {
  type EntryAction,
  type EntryForm,
  entryReducer,
  initialForm,
  settlePad,
} from '../../src/ui/sheets/entry/entry-form';

const TODAY = '2026-12-07';
const money = currencyOf('en_US', null, 'en_US');
const settle = (text: string) => applyTillKey(text, '=', money.digits, (t) => typedSum(t, money));
const step = (f: EntryForm, a: EntryAction) => settlePad(f, entryReducer(f, a), settle);

const typed = (text: string) => {
  let f = initialForm(null, 'CHK', TODAY, TODAY, false);
  f = step(f, { type: 'editAmount' });
  return step(f, { type: 'amount', text });
};

describe('entry sheet number pad', () => {
  it('settles a typed sum when Done closes the pad', () => {
    const f = step(typed('100.00+20.00'), { type: 'pad', open: false });
    expect(f.padOpen).toBe(false);
    expect(f.amountText).toBe('120.00');
  });

  it('settles a typed sum when another field closes the pad', () => {
    expect(step(typed('10.00×3'), { type: 'push', page: 'payee' }).amountText).toBe('30.00');
    expect(step(typed('10.00×3'), { type: 'toggleCalendar' }).amountText).toBe('30.00');
  });

  it('drops a trailing operator', () => {
    expect(step(typed('100.00+'), { type: 'pad', open: false }).amountText).toBe('100.00');
  });

  it('leaves a plain amount, and the text while the pad stays open', () => {
    expect(step(typed('12.34'), { type: 'pad', open: false }).amountText).toBe('12.34');
    expect(typed('100.00+20.00').amountText).toBe('100.00+20.00');
  });
});
