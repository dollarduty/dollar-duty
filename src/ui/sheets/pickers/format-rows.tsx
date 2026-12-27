// How a budget writes money and dates, as rows of a form: New Budget, the imports and Plan Settings all show these. The
// desktop's is src/desktop/app/FormatFields.tsx, with the same menus and words (engine/edit/formats.ts).
import { CURRENCIES, currencyName, currencyOf, type NumberFormat, type Placement } from '../../../engine/budget/model';
import {
  currencyOfFormats,
  DATE_OPTIONS,
  dateFormatOf,
  FORMAT_WORDS,
  type Formats,
  NUMBER_OPTIONS,
  placementOptions,
  withCurrency,
  withDates,
  withNumbers,
  ynab4Note,
} from '../../../engine/edit';
import { SelectRow } from '../../kit';

const labelOf = <V extends string>(options: readonly { value: V; label: string }[], value: V) =>
  options.find((o) => o.value === value)?.label ?? value;

const items = (options: readonly { value: string; label: string }[]) =>
  options.map((o) => (
    <option key={o.value} value={o.value}>
      {o.label}
    </option>
  ));

/** `currency` false leaves the currency out (an import keeps its source's). `note` is the section's own footer; what YNAB 4 will show, when that differs, comes first. */
export function FormatRows({
  heading,
  formats,
  onChange,
  currency = true,
  note,
}: {
  heading: string;
  formats: Formats;
  onChange: (next: Formats) => void;
  currency?: boolean;
  note?: string;
}) {
  const language = navigator.language;
  const { symbol } = currencyOf(formats.currencyLocale, null, formats.dateLocale, formats.look);
  const iso = currencyOfFormats(formats);
  const placements = placementOptions(formats, symbol);
  const said = ynab4Note(formats);
  return (
    <section className="ios-section">
      <h3 className="ios-section-header">{heading}</h3>
      <div className="ios-group">
        {currency && (
          <SelectRow
            label={FORMAT_WORDS.currency}
            value={iso}
            shown={currencyName(iso)}
            onChange={(v) => onChange(withCurrency(formats, v, language))}
          >
            {CURRENCIES.map((c) => (
              <option key={c.iso} value={c.iso}>
                {c.label}
              </option>
            ))}
          </SelectRow>
        )}
        {/* The row shows the choice without its sample, which wouldn't fit beside the label. */}
        <SelectRow
          label={FORMAT_WORDS.placement}
          value={formats.look.placement}
          shown={labelOf(placements, formats.look.placement).replace(/ \(.*/, '')}
          onChange={(v) => onChange(withNumbers(formats, { placement: v as Placement }, language))}
        >
          {items(placements)}
        </SelectRow>
        <SelectRow
          label={FORMAT_WORDS.number}
          value={formats.look.number}
          shown={formats.look.number}
          onChange={(v) => onChange(withNumbers(formats, { number: v as NumberFormat }, language))}
        >
          {items(NUMBER_OPTIONS)}
        </SelectRow>
        <SelectRow
          label={FORMAT_WORDS.date}
          value={dateFormatOf(formats)}
          shown={labelOf(DATE_OPTIONS, dateFormatOf(formats))}
          onChange={(v) => onChange(withDates(formats, v as (typeof DATE_OPTIONS)[number]['value'], language))}
        >
          {items(DATE_OPTIONS)}
        </SelectRow>
      </div>
      {said && <p className="ios-section-footer">{said}</p>}
      {note && <p className="ios-section-footer">{note}</p>}
    </section>
  );
}
