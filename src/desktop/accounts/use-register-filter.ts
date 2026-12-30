// What a register is filtered by: the search text, whose finished terms are chips, and a range of months.
import { useRef, useState } from 'react';
import { hasTerm, joinTerms, splitTerms, toggleTerm, withoutTerm } from '../../engine/budget/view';
import { useBudgets, useView } from '../data/context';
import type { Months } from '../model/routes';

type Left = { query: string; months: Months | null };
/** Each register's filters as they were left, by budget and account, until the app is loaded again. */
const filtersLeft = new WeakMap<ReturnType<typeof useBudgets>, Map<string, Left>>();

export function useRegisterFilter(
  accountId: string,
  search: string,
  initialMonths: Months | undefined,
  txn: string | undefined,
) {
  const view = useView();
  const leftKey = `${view.path}|${accountId}`;
  const budgets = useBudgets();
  const kept = filtersLeft.get(budgets) ?? new Map<string, Left>();
  filtersLeft.set(budgets, kept);
  // A link that asks for a search, months or a transaction shows just that, not the filters left here.
  const [left] = useState(() => (search || initialMonths || txn ? undefined : kept.get(leftKey)));
  // The search text is the register's one filter model (engine/budget/view/filter-terms.ts): the terms ended with a comma
  // are its chips, the rest is what the field shows. A search the page opens with is all chips.
  const decimalComma = view.currency.decimal === ',';
  const [query, putQuery] = useState(() => {
    if (left) return left.query;
    const { terms, text } = splitTerms(search, decimalComma);
    return joinTerms(text.trim() ? [...terms, text.trim()] : terms);
  });
  const { terms, text: typed } = splitTerms(query, decimalComma);
  const [months, putMonths] = useState<Months | null>(left?.months ?? initialMonths ?? null);
  const now = useRef({ query, months });
  const setQuery = (next: string) => {
    now.current = { ...now.current, query: next };
    kept.set(leftKey, now.current);
    putQuery(next);
  };
  const setMonths = (next: Months | null) => {
    now.current = { ...now.current, months: next };
    kept.set(leftKey, now.current);
    putMonths(next);
  };
  const [dateOpen, setDateOpen] = useState(false);
  /** Puts `text` in the search field and focuses it, so its drop-down lists what can follow ("Payee: "). */
  const typeIn = (text: string, q = query) => {
    setQuery(joinTerms(splitTerms(q, decimalComma).terms, text));
    setTimeout(() => document.querySelector<HTMLInputElement>('.dd-reg-tools [data-dd-find]')?.focus(), 0);
  };
  // A kind begun and not yet given a value ("Payee: ") narrows nothing while its drop-down is
  // chosen from: alone, desktop's search reads it as the blank payee.
  const applied = /^[a-z]+:\s*$/i.test(typed.trim()) ? joinTerms(terms) : query;
  const filterKey = `${accountId}|${applied.trim()}|${months?.from ?? ''}-${months?.to ?? ''}`;
  // The one filter on, when there is just one: its empty register is good news ("Everything has cleared").
  const only = [...terms, typed.trim()].filter(Boolean).length === 1 ? [...terms, typed.trim()].filter(Boolean)[0] : '';

  return {
    query,
    setQuery,
    /** The finished terms, each a chip, and what is still being typed. */
    terms,
    typed,
    months,
    setMonths,
    /** The search as it is applied. */
    applied,
    /** Changes whenever what is listed is asked for anew. */
    filterKey,
    only,
    dateOpen,
    setDateOpen,
    isOn: (term: string) => hasTerm(query, term, decimalComma),
    toggle: (term: string) => setQuery(toggleTerm(query, term, decimalComma)),
    remove: (term: string) => setQuery(withoutTerm(query, term, decimalComma)),
    edit: (term: string) => typeIn(term, withoutTerm(query, term, decimalComma)),
    clear: () => {
      setQuery('');
      setMonths(null);
    },
  };
}

export type RegisterFilter = ReturnType<typeof useRegisterFilter>;
