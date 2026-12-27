// How a budget writes money and dates, as new YNAB's New Plan lays it out: the currency and where its sign goes side by
// side, then the number format and the date format. New Budget, the imports and Settings all show this one block; the
// phone's is src/ui/sheets/pickers/format-rows.tsx, with the same menus and words (engine/edit/formats.ts).
import { type ReactNode, useId } from 'react';
import { CURRENCIES, currencyOf, type NumberFormat, type Placement } from '../../engine/budget/model';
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
} from '../../engine/edit';
import { Icon } from '../kit';

/** A label over its control, as every field of the form has. */
export function Labelled({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="dd-labelled">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

/** A native menu that fills its field: the browser's own list, for the hundred currencies typing a letter finds. */
export function FieldSelect<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id?: string;
  /** Its name, where no label is drawn. */
  label?: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
  disabled?: boolean;
}) {
  return (
    <span className="dd-field-select">
      <select
        id={id}
        aria-label={label}
        className="k-field"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as V)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="caret" size={10} />
    </span>
  );
}

const CURRENCY_OPTIONS = CURRENCIES.map((c) => ({ value: c.iso, label: c.label }));

/** `currency` false leaves the currency out (an import keeps its source's). `note` is what to say when YNAB 4 shows the same. */
export function FormatFields({
  formats,
  onChange,
  currency = true,
  disabled,
  note,
}: {
  formats: Formats;
  onChange: (next: Formats) => void;
  currency?: boolean;
  disabled?: boolean;
  note?: string;
}) {
  const language = navigator.language;
  const { symbol } = currencyOf(formats.currencyLocale, null, formats.dateLocale, formats.look);
  const said = ynab4Note(formats) ?? note;
  return (
    <>
      <div className="dd-field-pair">
        {currency && (
          <Labelled label={FORMAT_WORDS.currency}>
            {(id) => (
              <FieldSelect
                id={id}
                disabled={disabled}
                value={currencyOfFormats(formats)}
                options={CURRENCY_OPTIONS}
                onChange={(iso) => onChange(withCurrency(formats, iso, language))}
              />
            )}
          </Labelled>
        )}
        <Labelled label={FORMAT_WORDS.placement}>
          {(id) => (
            <FieldSelect<Placement>
              id={id}
              disabled={disabled}
              value={formats.look.placement}
              options={placementOptions(formats, symbol)}
              onChange={(placement) => onChange(withNumbers(formats, { placement }, language))}
            />
          )}
        </Labelled>
      </div>
      <Labelled label={FORMAT_WORDS.number}>
        {(id) => (
          <FieldSelect<NumberFormat>
            id={id}
            disabled={disabled}
            value={formats.look.number}
            options={NUMBER_OPTIONS}
            onChange={(number) => onChange(withNumbers(formats, { number }, language))}
          />
        )}
      </Labelled>
      <Labelled label={FORMAT_WORDS.date}>
        {(id) => (
          <FieldSelect
            id={id}
            disabled={disabled}
            value={dateFormatOf(formats)}
            options={DATE_OPTIONS}
            onChange={(date) => onChange(withDates(formats, date, language))}
          />
        )}
      </Labelled>
      {said && <p className="dd-field-note">{said}</p>}
    </>
  );
}
