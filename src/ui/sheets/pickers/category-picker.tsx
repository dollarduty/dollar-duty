// The lists the entry sheet pushes pages for: categories (with their balances) and plain choices like accounts.
import { useMemo, useState } from 'react';
import { balanceKind, type Category, type CategoryMonth } from '../../../engine/budget/model';
import type { BudgetView } from '../../../engine/budget/session';
import { findCategories } from '../../../engine/words/find';
import { Check, SearchField, Section } from '../../kit';

export function CategoryList({
  categories,
  currency,
  balances,
  incomeFirst,
  selected,
  budgetOnly = false,
  exclude,
  focusSearch = false,
  onSplit,
  toBudget,
  onPick,
}: {
  categories: Category[];
  currency: BudgetView['currency'];
  balances: Record<string, CategoryMonth>;
  incomeFirst: boolean;
  selected?: string;
  /** Leave out the income categories, e.g. when moving money between budget categories. */
  budgetOnly?: boolean;
  exclude?: string | readonly string[];
  /** The keyboard is up in the search field as the page opens, for the transaction sheet's category pages. */
  focusSearch?: boolean;
  /** Offers to split the transaction across categories instead, above the list. */
  onSplit?: () => void;
  /** The month's Available to Budget, above the categories: another place money can come from or go to. */
  toBudget?: { name: string; amount: number; onPick: () => void };
  onPick: (c: Category) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shownToBudget = !!toBudget?.name.toLowerCase().includes(q);
  const skip = ([] as string[]).concat(exclude ?? []);
  const skipKey = skip.join('\n');
  const groups = useMemo(() => {
    const map = new Map<string, Category[]>();
    // While searching, the groups and categories come best match first (engine/words/find.ts).
    for (const c of findCategories(categories, q)) {
      if ((budgetOnly && c.income) || skip.includes(c.id)) continue;
      map.set(c.group, [...(map.get(c.group) ?? []), c]);
    }
    const list = [...map.entries()];
    if (q) return list;
    // Income's group by the categories in it, whatever the rules call it (Income, or new YNAB's Inflow).
    const income = list.filter(([, cs]) => cs[0]?.income);
    const rest = list.filter(([, cs]) => !cs[0]?.income);
    return incomeFirst ? [...income, ...rest] : [...rest, ...income];
  }, [categories, q, incomeFirst, budgetOnly, skipKey]);

  return (
    <div className="ios-page-body">
      {onSplit && (
        <Section>
          <button type="button" className="ios-row tinted" onClick={onSplit}>
            Split Across Categories
          </button>
        </Section>
      )}
      <SearchField value={query} placeholder="Search Categories" onInput={setQuery} focusOnMount={focusSearch} />
      {toBudget && shownToBudget && (
        <Section>
          <button type="button" className="ios-row" onClick={toBudget.onPick}>
            <span className="ios-row-label grow">{toBudget.name}</span>
            <span className={`pick-amount ${balanceKind(currency, toBudget.amount)}`}>
              <span className="money">{currency.format(toBudget.amount)}</span>
            </span>
          </button>
        </Section>
      )}
      {groups.map(([group, cats]) => (
        <Section key={group} title={group}>
          {cats.map((c) => {
            const available = balances[c.id]?.[2];
            return (
              <button type="button" key={c.id} className="ios-row" onClick={() => onPick(c)}>
                <span className="ios-row-label grow">{c.name}</span>
                {!c.income && (
                  <span className={`pick-amount ${balanceKind(currency, available ?? 0)}`}>
                    <span className="money">{currency.format(available ?? 0)}</span>
                  </span>
                )}
                {c.id === selected && <Check />}
              </button>
            );
          })}
        </Section>
      ))}
      {!groups.length && !shownToBudget && <div className="ios-empty">No categories match “{query.trim()}”.</div>}
    </div>
  );
}

export function ListPicker({
  sections,
  onPick,
}: {
  sections: { title: string; items: { id: string; label: string; selected?: boolean }[] }[];
  onPick: (id: string) => void;
}) {
  return (
    <div className="ios-page-body">
      {sections
        .filter((s) => s.items.length)
        .map((s) => (
          <Section key={s.title} title={s.title}>
            {s.items.map((i) => (
              <button type="button" key={i.id} className="ios-row" onClick={() => onPick(i.id)}>
                <span className="ios-row-label grow">{i.label}</span>
                {i.selected && <Check />}
              </button>
            ))}
          </Section>
        ))}
    </div>
  );
}
