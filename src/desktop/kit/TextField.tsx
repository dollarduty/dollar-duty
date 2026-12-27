// Text fields. TextField is a plain one-line field; MoneyField reads what is typed with the engine's own rule
// (src/engine/edit: digits, the currency's separators, + − × ÷ and a keyboard's * and /), shows when that isn't an
// amount, and draws the figure the way figures are drawn: tabular, at the end of the line, isolated for right-to-left.
import { forwardRef, type InputHTMLAttributes, useEffect, useState } from 'react';
import { Input } from 'react-aria-components';
import type { Currency } from '../../engine/budget/model';
import { dayKey, dayPlaceholder, isDay, numericDate, typedAmount, typedDay, typedSum } from '../../engine/edit';
import { continuesSum } from '../model/sum-keys';

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> & {
  value: string;
  onChange: (text: string) => void;
};

export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
  { onChange, className, ...props },
  ref,
) {
  return (
    <Input
      ref={ref}
      {...props}
      onChange={(e) => onChange(e.target.value)}
      className={className ? `k-field ${className}` : 'k-field'}
    />
  );
});

/** Whether `text` is a typed amount the field takes: blank (nothing typed) or a sum the engine reads. */
export function readable(text: string, currency: Currency, signed = false): boolean {
  if (!text.trim()) return true;
  return (signed ? typedSum(text, currency) : typedAmount(text, currency)) !== null;
}

/** With the figure selected, + × ÷ (and −, unless the field is `signed`, where − makes it negative) go on from it (model/sum-keys.ts). */
export const MoneyField = forwardRef<HTMLInputElement, FieldProps & { currency: Currency; signed?: boolean }>(
  function MoneyField({ currency, signed, className, onKeyDown, ...props }, ref) {
    const invalid = !readable(props.value, currency, signed);
    return (
      <TextField
        ref={ref}
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        {...props}
        onKeyDown={(e) => {
          const f = e.currentTarget;
          if (
            !e.metaKey &&
            !e.ctrlKey &&
            !e.altKey &&
            continuesSum(e.key, f.value, f.selectionStart, f.selectionEnd, !signed)
          )
            f.setSelectionRange(f.value.length, f.value.length);
          onKeyDown?.(e);
        }}
        className={className ? `k-money-field ${className}` : 'k-money-field'}
      />
    );
  },
);

/** A day as the field shows it: the locale's numeric form, or the text as it is if it isn't a day yet. */
const shownDay = (day: string, dates: string) => (isDay(day) ? numericDate(day, dates) : day);

/**
 * A day field read in the budget's date locale, as the register reads it: typed "11/05/2026" is November 5 in en-US and
 * May 11 in en-GB. It reports a day only once the text is a real one; blurring writes the value back in the locale's form.
 * It answers YNAB 4's date keys (dayKey: ↑ ↓ a day, T today, m/M and y/Y the month's and year's ends), from `today`.
 */
export const DayField = forwardRef<
  HTMLInputElement,
  Omit<FieldProps, 'value' | 'onChange'> & {
    value: string;
    dates: string;
    today: string;
    onChange: (day: string) => void;
  }
>(function DayField({ value, dates, today, onChange, onBlur, onKeyDown, ...props }, ref) {
  const [text, setText] = useState(() => shownDay(value, dates));
  // The value changing from outside (a new day picked elsewhere) replaces the text; a field being typed into keeps its text.
  useEffect(() => {
    setText((t) => (typedDay(t, dates) === value ? t : shownDay(value, dates)));
  }, [value, dates]);
  return (
    <TextField
      ref={ref}
      inputMode="numeric"
      dir="ltr"
      autoComplete="off"
      spellCheck={false}
      placeholder={dayPlaceholder(dates)}
      aria-invalid={text.trim() !== '' && typedDay(text, dates) === null ? true : undefined}
      {...props}
      value={text}
      onChange={(next) => {
        setText(next);
        const day = typedDay(next, dates);
        if (day !== null) onChange(day);
      }}
      onKeyDown={(e) => {
        const next = e.metaKey || e.ctrlKey || e.altKey ? null : dayKey(e.key, text, dates, today);
        if (next !== null) {
          e.preventDefault();
          setText(next);
          const day = typedDay(next, dates);
          if (day !== null) onChange(day);
        }
        onKeyDown?.(e);
      }}
      onBlur={(e) => {
        setText(shownDay(value, dates));
        onBlur?.(e);
      }}
    />
  );
});
