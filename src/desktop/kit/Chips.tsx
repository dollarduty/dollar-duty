// One choice of a few, as a row of chips (a filter's): react-aria's RadioGroup, so it is one tab stop, the arrow keys move
// and choose (mirrored in right-to-left), and a screen reader hears "radio, 2 of 3". A chip may carry a count, drawn as a
// pill at its end. With onClear, choosing the chosen chip again clears it (a filter's back to All). What follows the chips in the row (a More menu) is the caller's, as `children`.
import type { ReactNode } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

export interface ChipOption<Id extends string> {
  id: Id;
  label: string;
  /** What the choice does, on hover. */
  title?: string;
  /** A count drawn at the chip's end; none when undefined. */
  count?: number;
  /** A count that is a warning (something overspent). */
  tone?: 'negative';
  /** What a screen reader hears, when the label and count alone don't say it. */
  'aria-label'?: string;
}

export function Chips<Id extends string>({
  label,
  options,
  value,
  onChange,
  onClear,
  children,
}: {
  label: string;
  options: ChipOption<Id>[];
  value: Id | null;
  onChange: (id: Id) => void;
  onClear?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="k-chips">
      <RadioGroup
        aria-label={label}
        orientation="horizontal"
        value={value}
        onChange={(v) => onChange(v as Id)}
        className="k-chips-group"
      >
        {options.map((o) => (
          <Radio
            key={o.id}
            value={o.id}
            className="k-chip"
            aria-label={o['aria-label']}
            onPress={onClear && o.id === value ? onClear : undefined}
          >
            <span className="k-chip-text" title={o.title}>
              {o.label}
            </span>
            {o.count !== undefined && (
              // Keyed by the count, so a new count pops in.
              <span key={o.count} className="k-chip-count" data-tone={o.tone}>
                <bdi>{o.count}</bdi>
              </span>
            )}
          </Radio>
        ))}
      </RadioGroup>
      {children}
    </div>
  );
}
