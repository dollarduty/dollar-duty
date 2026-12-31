// The register's filters, one model (engine/budget/view/filter-terms.ts): the search text. The View panel adds a
// term (a cleared state, a flag, approval) or a range of months; the search field's drop-down offers the rest (Payee:,
// Category:, an amount). Every filter then shows as a chip in plain words, × to take it off, pressed to change it.
// Linear's and GitHub's filter bar, over desktop's search.
import { type ReactNode, useMemo } from 'react';
import { type ChipWords, chipWords, CLEARED, RECONCILED, UNCLEARED } from '../../engine/budget/view';
import { FLAGS, flagLabel } from '../../engine/budget/model';
import { useOpenBudget, useView } from '../data/context';
import { monthName } from '../model/months';
import { NEEDS_CATEGORY, TO_APPROVE } from '../model/attention';
import type { Months } from '../model/routes';
import { FLAG_COLORS } from '../ui/flags';
import { Button, Icon, Text } from '../kit';

/** The states the View panel filters by, each with the search term it adds. */
const STATES = [
  ['Uncleared', UNCLEARED],
  ['Cleared', CLEARED],
  ['Reconciled', RECONCILED],
  ['To approve', TO_APPROVE],
  ['Needs a category', NEEDS_CATEGORY],
] as const;

const months = (m: Months, dates: string) =>
  m.from === m.to ? monthName(m.from, dates) : `${monthName(m.from, dates)} – ${monthName(m.to, dates)}`;

/** The View panel's filters: each state with how many it finds in the whole register, and each flag, on or off at once. */
export function ViewFilters({
  accountId,
  isOn,
  onTerm,
}: {
  accountId: string;
  isOn: (term: string) => boolean;
  /** A term chosen: on, or off when it was on. */
  onTerm: (term: string) => void;
}) {
  const open = useOpenBudget();
  const { flagNames } = useView();
  const counts = useMemo(() => STATES.map(([, term]) => open.search(accountId, term).rows.length), [open, accountId]);
  const chip = (term: string, children: ReactNode) => (
    <Button
      key={term}
      variant="bare"
      className="k-chip"
      data-on={isOn(term) || undefined}
      aria-pressed={isOn(term)}
      onPress={() => onTerm(term)}
    >
      {children}
    </Button>
  );
  return (
    <>
      <Text className="dd-view-label" style={{ marginTop: 6 }}>
        Show only
      </Text>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons, not a form's fields */}
      <div className="k-chips" role="group" aria-label="Show only" style={{ flexWrap: 'wrap' }}>
        {STATES.map(([text, term], i) =>
          chip(
            term,
            <>
              {text}
              <span className="k-chip-count">
                <bdi>{counts[i]}</bdi>
              </span>
            </>,
          ),
        )}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of buttons, not a form's fields */}
      <div className="k-chips" role="group" aria-label="Flag" style={{ flexWrap: 'wrap' }}>
        {FLAGS.map((f) =>
          chip(
            `Flag: ${f}`,
            <>
              <Icon name="flag" size={12} className="dd-pennant" style={{ color: FLAG_COLORS[f] }} />
              {flagLabel(f, flagNames)}
            </>,
          ),
        )}
        {chip(
          'Flag: None',
          <>
            <Icon name="flag-outline" size={12} className="dd-pennant" style={{ color: 'var(--d-muted)' }} />
            No flag
          </>,
        )}
      </div>
    </>
  );
}

/**
 * Every filter on the register as a chip: the date range, then each search term in plain words. Pressing a chip
 * changes it (the View panel for the range, or the term back in the search field); × takes it off. With two or more,
 * Clear all.
 */
export function FilterChips({
  range,
  terms,
  onEditRange,
  onClearRange,
  onEdit,
  onRemove,
  onClearAll,
}: {
  range: Months | null;
  terms: readonly string[];
  onEditRange: () => void;
  onClearRange: () => void;
  onEdit: (term: string) => void;
  onRemove: (term: string) => void;
  onClearAll: () => void;
}) {
  const { currency, flagNames } = useView();
  const count = terms.length + (range ? 1 : 0);
  if (!count) return null;
  return (
    <ul className="dd-filter-chips" aria-label="Filters">
      {range && (
        <Chip
          words={{ kind: 'Date', value: months(range, currency.dates) }}
          onEdit={onEditRange}
          onRemove={onClearRange}
        />
      )}
      {terms.map((t) => (
        <Chip key={t} words={chipWords(t, flagNames)} onEdit={() => onEdit(t)} onRemove={() => onRemove(t)} />
      ))}
      {count > 1 && (
        <li>
          <Button variant="bare" className="dd-filter-clear" onPress={onClearAll}>
            Clear all
          </Button>
        </li>
      )}
    </ul>
  );
}

/** One filter: what it keeps, in words, and its ×. */
function Chip({ words, onEdit, onRemove }: { words: ChipWords; onEdit: () => void; onRemove: () => void }) {
  const said = `${words.kind ? `${words.kind} ` : ''}${words.value}`;
  return (
    <li className="dd-filter-chip">
      <button
        type="button"
        className="dd-filter-chip-body k-layer"
        title={`Change the filter: ${said}`}
        onClick={onEdit}
      >
        {words.flag && <Icon name="flag" size={12} className="dd-pennant" style={{ color: FLAG_COLORS[words.flag] }} />}
        {words.kind && <span className="kind">{words.kind}</span>}
        <bdi className={words.kind === 'Outflow' || words.kind === 'Inflow' ? 'value money' : 'value'}>
          {words.value}
        </bdi>
      </button>
      <button
        type="button"
        className="dd-filter-chip-x k-layer"
        aria-label={`Remove the filter: ${said}`}
        title="Remove this filter"
        onClick={onRemove}
      >
        <Icon name="close" size={8} />
      </button>
    </li>
  );
}
