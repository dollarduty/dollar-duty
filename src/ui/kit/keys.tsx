// The app's own number pad, like the YNAB iPhone app's: for budgeted amounts and transaction amounts.
// It does not rely on the phone's keyboard, which iOS does not always bring up for web pages.
import type { ReactNode } from 'react';
import { tap } from './haptics';

const OPERATORS = ['+', '-', '×', '÷'];

/**
 * The text after pressing a key. With `fresh`, the first digit typed replaces the old amount
 * while an operator works on it. No more decimal places are typed than the currency has.
 */
export function applyKey(text: string, fresh: boolean, key: string, digits = 2): string {
  if (/[\d.]/.test(key)) {
    const base = fresh ? '' : text;
    const lastTerm = base.split(/[-+×÷]/).pop() ?? '';
    if (key === '.' && (digits === 0 || lastTerm.includes('.'))) return text;
    if (new RegExp(`\\.\\d{${digits}}$`).test(lastTerm)) return text;
    return base === '0' && key !== '.' ? key : base + key;
  }
  if (OPERATORS.includes(key)) return ((fresh ? text : text.replace(/[-+×÷]$/, '')) || '0') + key;
  if (key === 'back') return fresh ? '' : text.slice(0, -1);
  if (key === 'clear') return '';
  return text;
}

/**
 * Like `applyKey`, but digits fill the amount from the right, as on a till: 1 → 0.01, 2 → 0.12, 3 → 1.23.
 * Delete shifts the digits back out. Each term of a sum fills on its own; a term after × or ÷ is a plain
 * whole number to multiply or divide by. '=' settles the sum into one amount, read by `parse` (null when it is not a sum).
 */
export function applyTillKey(text: string, key: string, digits = 2, parse?: (text: string) => number | null): string {
  const head = text.match(/^.*[-+×÷]/)?.[0] ?? '';
  const term = text.slice(head.length);
  const factor = /[×÷]$/.test(head);
  const minor = BigInt(Math.round(Number(term || 0) * 10 ** digits));
  const show = (n: bigint) => {
    if (n === 0n) return head;
    const s = n.toString().padStart(digits + 1, '0');
    return head + (digits ? `${s.slice(0, -digits)}.${s.slice(-digits)}` : s);
  };
  if (/^\d+$/.test(key)) {
    if (factor) return term.length >= 6 ? text : head + (term === '0' ? '' : term) + key;
    const next = minor * 10n ** BigInt(key.length) + BigInt(key);
    // Thirteen digits is ample for a transaction and keeps the number exact.
    return next.toString().length > 13 ? text : show(next);
  }
  if (key === 'back') return term === '' || factor ? text.slice(0, -1) : show(minor / 10n);
  if (key === '=') {
    const value = /[-+×÷]/.test(text.slice(1)) ? parse?.(text) : null;
    return value == null ? text : value === 0 ? '' : value.toFixed(digits);
  }
  // The Spending/Inflow switch gives the sign, so an operator needs an amount to work on.
  if (OPERATORS.includes(key) && text === '') return text;
  return applyKey(text, false, key, digits);
}

/**
 * `applyTillKey` pad that opens on an amount: with `fresh`, the first digit or Delete starts from nothing, while an
 * operator works on the amount already there.
 */
export function applyFreshTillKey(
  text: string,
  fresh: boolean,
  key: string,
  digits = 2,
  parse?: (text: string) => number | null,
): string {
  const starts = fresh && (/^\d+$/.test(key) || key === 'back');
  return applyTillKey(starts ? '' : text, key, digits, parse);
}

export function NumberKeys({
  onKey,
  onDone,
  doneDisabled,
  gap,
  haptics,
  maths = true,
}: {
  onKey: (key: string) => void;
  onDone: () => void;
  doneDisabled?: boolean;
  /** Takes the empty cell before 0, for a pad that has its own key there; without the maths keys it shares Delete's cell. */
  gap?: ReactNode;
  /** The person's haptics setting: a press taps a haptic when it is on. */
  haptics: boolean;
  /** The person's Calculator Keys setting: off, the pad has no + − × ÷ = and its digits are wider. */
  maths?: boolean;
}) {
  const feel = () => {
    if (haptics) tap();
  };
  const key = (k: string, label: ReactNode, cls = '') => (
    <button
      type="button"
      className={`key ${cls}`}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        feel();
        onKey(k);
      }}
      aria-label={typeof label === 'string' ? label : k}
    >
      {label}
    </button>
  );
  const back = key(
    'back',
    <svg className="rtl-mirror" viewBox="0 0 24 24" width="28" height="28" aria-label="Delete">
      <path
        d="M9 5h11a1 1 0 011 1v12a1 1 0 01-1 1H9l-6-7z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d="M11.5 9.5l5 5M16.5 9.5l-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>,
    'op',
  );
  const done = (
    <button
      type="button"
      className={`key done${maths ? ' wide' : ''}`}
      disabled={doneDisabled}
      onClick={() => {
        feel();
        onDone();
      }}
    >
      Done
    </button>
  );
  // Without the maths keys: three wide digit columns, as on the system pad, with Delete and 0 and Done along the
  // bottom, so Done keeps the bottom trailing corner it has with the maths keys.
  if (!maths)
    return (
      <div className="keys plain">
        {key('7', '7')}
        {key('8', '8')}
        {key('9', '9')}
        {key('4', '4')}
        {key('5', '5')}
        {key('6', '6')}
        {key('1', '1')}
        {key('2', '2')}
        {key('3', '3')}
        {gap ? (
          <div className="key-pair">
            {gap}
            {back}
          </div>
        ) : (
          back
        )}
        {key('0', '0', 'zero')}
        {done}
      </div>
    );
  // Digits fill from the right, as on a till: 0 sits under the 2, with the gap before it.
  return (
    <div className="keys">
      {key('7', '7')}
      {key('8', '8')}
      {key('9', '9')}
      {key('×', '×', 'op')}
      {key('÷', '÷', 'op')}
      {key('4', '4')}
      {key('5', '5')}
      {key('6', '6')}
      {key('+', '+', 'op')}
      {key('-', '−', 'op')}
      {key('1', '1')}
      {key('2', '2')}
      {key('3', '3')}
      {key('=', '=', 'op wide')}
      {gap}
      {key('0', '0', 'zero')}
      {back}
      {done}
    </div>
  );
}
