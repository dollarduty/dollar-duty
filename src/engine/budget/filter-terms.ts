// A register's filters as the person sees them: the terms of desktop's search (search.ts parseSearch), each one a chip.
// The search text stays the one model: a chip is a term already ended with a comma, what is still being typed stays in
// the field, and every button that filters (a balance in the header, the Filter menu, a count) adds or removes a term,
// so the chips, the field and the rows never disagree. Read-only text work, no budget data.

/** Desktop's search for the uncleared transactions: what the header's Uncleared figure adds up. */
export const UNCLEARED = 'Is:Uncleared';
/** Cleared and reconciled together: what the header's Cleared figure adds up. */
export const CLEARED = 'Is:Cleared or Reconciled';
/** The reconciled transactions alone. */
export const RECONCILED = 'Is:Reconciled';

/** Every term that picks by cleared state: only one is ever kept, a new one replaces it. */
const STATUS = ['is:uncleared', 'is:cleared', 'is:reconciled', 'is:cleared or reconciled', 'is:unreconciled'];

const norm = (term: string) => term.replace(/\s*:\s*/, ':').replace(/\s+/g, ' ').trim().toLowerCase();

/** Whether two terms are the same filter, however spaced or cased ("is: uncleared" is "Is:Uncleared"). */
export function sameTerm(a: string, b: string): boolean {
  return norm(a) === norm(b);
}

/**
 * The terms of a search, as parseSearch reads them: parted by commas, though with a decimal comma a comma between
 * digits is the amount's own ("Outflow: 12,50"). The last part is what is still being typed: `text`. The rest are
 * `terms`, the chips.
 */
export function splitTerms(query: string, decimalComma = false): { terms: string[]; text: string } {
  const parts = query.split(decimalComma ? /(?<!\d),|,(?!\d)/ : ',');
  const text = (parts.pop() ?? '').trimStart();
  return { terms: parts.map((p) => p.trim()).filter(Boolean), text };
}

/** The search for `terms` and the text being typed: every term ended with a comma, as a picked suggestion is. */
export function joinTerms(terms: readonly string[], text = ''): string {
  return terms.map((t) => `${t}, `).join('') + text;
}

/** Whether the search holds `term` as a chip or as what is typed. */
export function hasTerm(query: string, term: string, decimalComma = false): boolean {
  const { terms, text } = splitTerms(query, decimalComma);
  return [...terms, text].some((t) => sameTerm(t, term));
}

/** The search with `term` added as a chip (once), what is typed kept. A cleared-state term replaces any other. */
export function withTerm(query: string, term: string, decimalComma = false): string {
  const { terms, text } = splitTerms(query, decimalComma);
  // Already a chip: left as it is, where it is.
  if (terms.some((t) => sameTerm(t, term))) return joinTerms(terms, sameTerm(text, term) ? '' : text);
  const status = STATUS.includes(norm(term));
  const kept = terms.filter((t) => !sameTerm(t, term) && !(status && STATUS.includes(norm(t))));
  return joinTerms(status ? [term, ...kept] : [...kept, term], sameTerm(text, term) ? '' : text);
}

/** The search without `term`, wherever it is. */
export function withoutTerm(query: string, term: string, decimalComma = false): string {
  const { terms, text } = splitTerms(query, decimalComma);
  return joinTerms(
    terms.filter((t) => !sameTerm(t, term)),
    sameTerm(text, term) ? '' : text,
  );
}

/** A header balance pressed: its term on, or off when it was already on. Any other cleared-state term gives way. */
export function toggleTerm(query: string, term: string, decimalComma = false): string {
  return hasTerm(query, term, decimalComma) ? withoutTerm(query, term, decimalComma) : withTerm(query, term, decimalComma);
}

/** The cleared-state term the search holds, if any: which header balance shows pressed. */
export function statusTerm(query: string, decimalComma = false): string | null {
  const { terms, text } = splitTerms(query, decimalComma);
  return [...terms, text].find((t) => STATUS.includes(norm(t))) ?? null;
}

/** The search without any cleared-state term: Working Balance's press, every transaction again. */
export function withoutStatus(query: string, decimalComma = false): string {
  const status = statusTerm(query, decimalComma);
  return status ? withoutTerm(query, status, decimalComma) : query;
}

/** How a chip reads: a term's kind in quiet words, then its value, or a flag's colour. Never the search syntax. */
export interface ChipWords {
  /** "Payee", "Memo has", "On or before"; none for a state that names itself ("Uncleared"). */
  kind: string | null;
  value: string;
  /** A flag's colour, drawn as its pennant. */
  flag?: string;
}

const IS_WORDS: Record<string, string> = {
  uncleared: 'Uncleared',
  cleared: 'Cleared',
  reconciled: 'Reconciled',
  'cleared or reconciled': 'Cleared',
  unreconciled: 'Not reconciled',
  approved: 'Approved',
  unapproved: 'To approve',
  needscategory: 'Needs a category',
  error: 'Has an error',
  reminder: 'Reminder',
  expense: 'Expense',
  'income or expense': 'Income or expense',
};

const KIND_WORDS: Record<string, string> = {
  payee: 'Payee',
  category: 'Category',
  account: 'Account',
  memo: 'Memo has',
  check: 'Check',
  on: 'On',
  before: 'On or before',
  after: 'On or after',
  outflow: 'Outflow',
  inflow: 'Inflow',
  income: 'Income',
};

/** A term in plain words, for its chip. */
export function chipWords(term: string): ChipWords {
  const colon = term.indexOf(':');
  if (colon < 0) return { kind: 'Has', value: `“${term.trim()}”` };
  const key = term.slice(0, colon).trim().toLowerCase();
  const value = term.slice(colon + 1).trim();
  if (key === 'is') return { kind: null, value: IS_WORDS[value.toLowerCase()] ?? value };
  if (key === 'flag') return value.toLowerCase() === 'none' ? { kind: null, value: 'No flag' } : { kind: null, value: `${value[0]?.toUpperCase() ?? ''}${value.slice(1).toLowerCase()} flag`, flag: `${value[0]?.toUpperCase() ?? ''}${value.slice(1).toLowerCase()}` };
  const kind = KIND_WORDS[key];
  if (!kind) return { kind: null, value: term.trim() };
  return { kind, value: value || '(Blank)' };
}
