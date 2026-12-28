// The register's filters, one model (engine/budget/view/filter-terms.ts): the search text. The Filter button's menu adds a
// term (a cleared state, a flag, approval) or starts one in the search field (Payee:, Category:, Memo:, an amount) so
// its drop-down lists the values; Date range… is YNAB 4's date filter, a range of months. Every filter then shows as a
// chip in plain words, × to take it off, pressed to change it. Linear's and GitHub's filter bar, over desktop's search.
import { useRef, useState } from 'react';
import { type ChipWords, chipWords, CLEARED, RECONCILED, UNCLEARED } from '../../engine/budget/view';
import { FLAGS, flagLabel } from '../../engine/budget/model';
import { useOpenBudget, useView } from '../data/context';
import { monthName, monthsBetween } from '../model/months';
import { NEEDS_CATEGORY, TO_APPROVE } from '../model/attention';
import type { Months } from '../model/routes';
import { FLAG_COLORS } from '../ui/flags';
import { Button, Icon, Menu, Popover, Select, Stack, Text } from '../kit';

/** What the menu's rows that start a term put in the search field: its drop-down then lists the values. */
const STARTS = [
  ['payee', 'Payee…', 'Payee: '],
  ['category', 'Category…', 'Category: '],
  ['memo', 'Memo…', 'Memo: '],
  ['outflow', 'Outflow amount…', 'Outflow: '],
  ['inflow', 'Inflow amount…', 'Inflow: '],
] as const;

/** The states the menu filters by, each with the search term it adds. */
const STATES = [
  ['uncleared', 'Uncleared', UNCLEARED],
  ['cleared', 'Cleared', CLEARED],
  ['reconciled', 'Reconciled', RECONCILED],
  ['approve', 'To approve', TO_APPROVE],
  ['needs', 'Needs a category', NEEDS_CATEGORY],
] as const;

const months = (m: Months, dates: string) =>
  m.from === m.to ? monthName(m.from, dates) : `${monthName(m.from, dates)} – ${monthName(m.to, dates)}`;

/**
 * The Filter button: its menu, and the date range's popover. `onTerm` adds a whole term; `onStart` puts the start of
 * one in the search field.
 */
export function FilterButton({
  accountId,
  range,
  onRange,
  onTerm,
  onStart,
  dateOpen,
  onDateOpen,
  isOn,
}: {
  accountId: string;
  /** Whether a term is on already: its row is ticked, and choosing it again takes it off. */
  isOn: (term: string) => boolean;
  range: Months | null;
  onRange: (m: Months | null) => void;
  /** A term chosen: on, or off when it was on. */
  onTerm: (term: string) => void;
  onStart: (text: string) => void;
  /** The date range's popover, open from the menu or from its chip. */
  dateOpen: boolean;
  onDateOpen: (open: boolean) => void;
}) {
  const open = useOpenBudget();
  const { flagNames } = useView();
  const trigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  // How many each state finds in the whole register, counted when the menu opens: the same search the row adds.
  const counts = menu
    ? Object.fromEntries(STATES.map(([name, , term]) => [name, open.search(accountId, term).rows.length]))
    : {};
  return (
    <>
      <Button ref={trigger} variant="bare" className="dd-tool" aria-label="Add a filter" onPress={() => setMenu(true)}>
        <Icon name="filter" size={16} /> Filter
      </Button>
      <Popover triggerRef={trigger} isOpen={menu} onOpenChange={setMenu} placement="bottom start">
        <Menu
          label="Filter by"
          items={[
            { type: Menu.label, name: 'state', text: 'Show only' },
            ...STATES.map(([name, text, term]) => ({
              name,
              text,
              figure: String(counts[name] ?? ''),
              icon: isOn(term) ? '✓' : undefined,
            })),
            Menu.line,
            { type: Menu.label, name: 'flag', text: 'Flag' },
            ...FLAGS.map((f) => ({
              name: `flag:${f}`,
              text: isOn(`Flag: ${f}`) ? `${flagLabel(f, flagNames)} ✓` : flagLabel(f, flagNames),
              icon: <Icon name="flag" size={16} className="dd-pennant" style={{ color: FLAG_COLORS[f] }} />,
            })),
            {
              name: 'flag:None',
              text: isOn('Flag: None') ? 'No flag ✓' : 'No flag',
              icon: <Icon name="flag-outline" size={16} className="dd-pennant" style={{ color: 'var(--d-muted)' }} />,
            },
            Menu.line,
            { name: 'dates', text: 'Date range…' },
            ...STARTS.map(([name, text]) => ({ name, text })),
          ]}
          onMenuSelect={(n) => {
            setMenu(false);
            const state = STATES.find(([name]) => name === n);
            const start = STARTS.find(([name]) => name === n);
            if (state) onTerm(state[2]);
            else if (n.startsWith('flag:')) onTerm(`Flag: ${n.slice(5)}`);
            // The menu closes first: the popover opens on the same button once it has.
            else if (n === 'dates') setTimeout(() => onDateOpen(true), 0);
            else if (start) onStart(start[2]);
          }}
        />
      </Popover>
      <DateRange
        accountId={accountId}
        trigger={trigger}
        range={range}
        onRange={onRange}
        isOpen={dateOpen}
        onOpenChange={onDateOpen}
      />
    </>
  );
}

/** YNAB 4's date filter: the months to show, from the register's first to its last. */
function DateRange({
  accountId,
  trigger,
  range,
  onRange,
  isOpen,
  onOpenChange,
}: {
  accountId: string;
  trigger: React.RefObject<HTMLButtonElement | null>;
  range: Months | null;
  onRange: (m: Months | null) => void;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const open = useOpenBudget();
  const { currency } = useView();
  const bounds = open.registerMonths(accountId);
  const [draft, setDraft] = useState<Months>(range ?? { from: bounds.to, to: bounds.to });
  const [was, setWas] = useState(isOpen);
  // Opened again: the draft starts from the range shown.
  if (isOpen !== was) {
    setWas(isOpen);
    if (isOpen) setDraft(range ?? { from: bounds.to, to: bounds.to });
  }
  const all = monthsBetween(
    range && range.from < bounds.from ? range.from : bounds.from,
    range && range.to > bounds.to ? range.to : bounds.to,
  );
  const options = all.map((m) => [m, monthName(m, currency.dates)] as const);
  return (
    <Popover triggerRef={trigger} isOpen={isOpen} onOpenChange={onOpenChange} placement="bottom start">
      <Stack style={{ padding: 12, gap: 10, width: 260 }}>
        <Text style={{ fontWeight: 'var(--fw-medium)' }}>Date range</Text>
        <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ width: 36 }}>From</Text>
          <Select
            aria-label="From"
            options={options}
            value={draft.from}
            onChange={(from) => setDraft((d) => ({ from, to: d.to < from ? from : d.to }))}
            style={{ flex: 1 }}
          />
        </Stack>
        <Stack style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ width: 36 }}>To</Text>
          <Select
            aria-label="To"
            options={options}
            value={draft.to}
            onChange={(to) => setDraft((d) => ({ from: d.from > to ? to : d.from, to }))}
            style={{ flex: 1 }}
          />
        </Stack>
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          <Button onPress={() => onOpenChange(false)}>Cancel</Button>
          <Button
            variant="primary"
            onPress={() => {
              onRange(draft);
              onOpenChange(false);
            }}
          >
            Apply
          </Button>
        </Stack>
      </Stack>
    </Popover>
  );
}

/**
 * Every filter on the register as a chip: the date range, then each search term in plain words. Pressing a chip
 * changes it (the range's popover, or the term back in the search field); × takes it off. With two or more, Clear all.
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
