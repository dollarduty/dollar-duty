import { Money } from '../ui/Money';
import { Stack, Text } from '../kit';
import { FilterChips } from './FilterBar';
import type { RegisterFilter } from './use-register-filter';
import type { RegisterRows } from './use-register-rows';

/**
 * The filters on, each a chip, and what they find: a row of its own under the toolbar while any is on, so the toolbar's
 * buttons never move or wrap (Linear's and GitHub's filter bar).
 */
export function RegisterFilters({ filter, searched }: { filter: RegisterFilter; searched: RegisterRows['searched'] }) {
  const { terms, months } = filter;
  if (!terms.length && !months && !searched) return null;
  return (
    <div className="dd-reg-filters">
      <FilterChips
        range={months}
        terms={terms}
        onEditRange={() => filter.setDateOpen(true)}
        onClearRange={() => filter.setMonths(null)}
        onEdit={filter.edit}
        onRemove={filter.remove}
        onClearAll={() => {
          filter.setQuery(filter.typed);
          filter.setMonths(null);
        }}
      />
      <Stack style={{ flex: 1 }} />
      {searched && (
        <Text className="dd-reg-found" aria-live="polite">
          {searched.matched} {searched.matched === 1 ? 'transaction' : 'transactions'} · Total{' '}
          <Money amount={searched.total} symbol />
        </Text>
      )}
    </div>
  );
}
