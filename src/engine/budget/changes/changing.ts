// What every kind of change is worked out with, and what it comes to. A change is one entry in a table of its subject
// (transactions, accounts, budgeting, matching, categories, payees, reconcile, scheduling): the facts it changes, checked
// against the budget as the screens show it. record.ts keeps the tables together and puts the result in the log.
import { type Currency, currencyOf } from '../../core/currency';
import { chosenLook } from '../../core/number-look';
import type { Entity, Entries } from '../../sync';
import { context, text } from './records';
import type { Ctx, Done, Fact, PayeeModes } from '../model';
import type { OwnPayees } from './line-payees';
import { fold, type Ids, type Log } from './log';

/** The budget as the screens show it, and what a change needs to be worked out against it. */
export interface Work {
  c: Ctx;
  currency: Currency;
  log: Log;
  ids: Ids;
  /** How payees fill in an import's categories. */
  modes: PayeeModes;
  /** The payees split lines have of their own. */
  own: OwnPayees;
  money(n: number): string;
  /** What a record is called; `fallback` when it has no name. */
  name(id: string | null, fallback: string): string;
  /** Made on this phone and not uploaded yet. */
  isNew(id: string): boolean;
  /** `id` when it is an open account, else null. */
  account(id: string | null): string | null;
  /** Whether an account is called `n`, in any case. */
  nameTaken(n: string): boolean;
}

/** What an import did, as desktop's import results count it. */
export interface ImportCounts {
  imported: number;
  matched: number;
  already: number;
  beforeStart: number;
}

/**
 * What a change comes to: the facts to record under `label` in the history (one with no label is not listed there), an act
 * to take back instead, or nothing, with what to tell the person when there is something to tell.
 */
export type Outcome =
  | { facts: Fact[]; label: string; done: Done; accountId?: string; imported?: ImportCounts }
  | { takesBack: string; done: Done }
  | { done: Done | null; imported?: ImportCounts };

/** A table of changes: each kind by the key that names it, with the function that works it out. */
export type Handlers<Kinds> = { [K in keyof Kinds]: (work: Work, change: Kinds[K]) => Outcome };

/** The table entries of kinds that share one function, as they share its checks. */
export const together = <K extends string, C>(
  kinds: readonly K[],
  handler: (work: Work, change: C) => Outcome,
): Record<K, (work: Work, change: C) => Outcome> =>
  Object.fromEntries(kinds.map((k) => [k, handler])) as Record<K, (work: Work, change: C) => Outcome>;

export const noted = (label: string, facts: Fact[], done: Done, accountId?: string): Outcome => ({
  label,
  facts,
  done,
  accountId,
});
export const unchanged = (done: Done | null = null): Outcome => ({ done });

export const isDate = (d: unknown): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
export const isMonth = (m: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** The budget the screens show, ready to change. */
export function workOn(
  synced: ReadonlyMap<string, Entity>,
  log: Log,
  ids: Ids,
  modes: PayeeModes = {},
  formats?: Entries,
  own: OwnPayees = {},
): Work {
  const replica = fold(synced, log);
  const c = context(replica);
  const meta = [...replica.entities.values()].find((e) => e.entityType === 'budgetMetaData' && !e.isTombstone);
  const locale = String(meta?.currencyLocale ?? 'en_US');
  const currency = currencyOf(
    locale,
    (meta?.currencyISOSymbol as string | null) ?? null,
    String(meta?.dateLocale ?? 'en_US'),
    chosenLook(formats, locale),
  );
  return {
    c,
    currency,
    log,
    ids,
    modes,
    own,
    money: currency.format,
    name: (id, fallback) => text(c.live(id ?? '')?.name ?? c.live(id ?? '')?.accountName) || fallback,
    isNew: (id) => replica.changed.has(id) && !synced.get(id),
    account(id) {
      const e = id ? c.live(id) : undefined;
      return id && e?.entityType === 'account' && !e.hidden ? id : null;
    },
    nameTaken: (n) =>
      [...replica.entities.values()].some(
        (e) => e.entityType === 'account' && !e.isTombstone && text(e.accountName).toLowerCase() === n.toLowerCase(),
      ),
  };
}
