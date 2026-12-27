// Desktop's DateSelectorTooltip, which the reports and the registers' Dates button share: the quick choices (This Month,
// Latest 3 Months, This Year, Last Year, All Dates) within the months there are, or any first and last month.
import { type DatePreset, formatShortMonth, presetOf } from '../../../engine/budget/reports';
import type { MonthRange } from '../../../engine/budget/view';
import { Check, Section } from '../../kit';

export {
  type DatePreset,
  datePresets,
  datesLabel,
  formatMonth,
  formatShortMonth,
  monthsOf,
  presetOf,
  reportPresets,
  stepRange,
} from '../../../engine/budget/reports';

/** The dates filter: desktop's quick choices, or any first and last month. */
export function DatesPage({
  range,
  months,
  presets,
  dates,
  onRange,
}: {
  range: MonthRange & { label?: string };
  months: string[];
  presets: DatePreset[];
  dates: string;
  onRange: (r: MonthRange & { label?: string }) => void;
}) {
  const chosen = presetOf(range, presets);
  const monthRow = (label: string, value: string, set: (m: string) => MonthRange) => (
    <label className="ios-row">
      <span className="ios-row-label grow">{label}</span>
      <span className="ios-row-value">{formatShortMonth(value, dates)}</span>
      <select
        className="ios-overlay"
        value={value}
        aria-label={label}
        onChange={(e) => onRange(set(e.currentTarget.value))}
      >
        {months.map((m) => (
          <option key={m} value={m}>
            {formatShortMonth(m, dates)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="ios-page-body">
      <Section>
        {presets.map((p) => (
          // biome-ignore lint/a11y/useSemanticElements: an iOS checkmark row, not a radio input
          <button
            type="button"
            key={p.label}
            className="ios-row"
            role="radio"
            aria-checked={p === chosen}
            onClick={() => onRange(p)}
          >
            <span className="ios-row-label grow">{p.label}</span>
            {p === chosen && <Check />}
          </button>
        ))}
      </Section>
      <Section>
        {/* Desktop swaps a range chosen backwards; so does this. */}
        {monthRow('From', range.from, (m) => ({ from: m < range.to ? m : range.to, to: m < range.to ? range.to : m }))}
        {monthRow('To', range.to, (m) => ({
          from: m > range.from ? range.from : m,
          to: m > range.from ? m : range.from,
        }))}
      </Section>
    </div>
  );
}
