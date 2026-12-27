// Import from Bank (docs/bank-import.md): a bank's transactions pulled through SimpleFIN Bridge and handed to Import
// Transactions as one file account per linked bank account, so a pull writes nothing an imported file wouldn't: the
// person sees the preview and presses Import, and `{ import }` writes the rows, unapproved, matched and deduplicated
// (src/engine/budget/changes/importing.ts, `fromBank`).
//
// The SimpleFIN access URL is a password to the person's bank data. It is kept only on this device (`dd.bankImport` in
// the store the host hands over, shared by the phone and desktop views), never in the budget or Dropbox, and never
// shown to the screens. The host hands over the network and the clock too.
import { currencyOfFormats, type FileAccount, rememberAccount } from '../edit';
import type { KeyValue } from '../kv';
import { bankFileAccount, bankLabel, utcDay } from './file-account';
import { type BankAccount, BankProblem, claim, type FetchLike, fetchAccounts } from './simplefin';
import { BANK_WORDS } from './words';

/** What the host hands over. */
export interface BankHost {
  /**
   * The device's own storage; null where it is refused (a private window). It must fail when it can't keep something:
   * a setup token works once, so the person is told rather than left with a connection gone at the next reload.
   */
  store: KeyValue | null;
  fetch: FetchLike;
  /** The time, in milliseconds. */
  clock: () => number;
}

/** Bank Import as it stands on this device. */
export interface BankState {
  connected: boolean;
  /** The bank accounts of the connection, each with the account of `budget` its transactions go into. */
  accounts(budget: string): { id: string; label: string; linked: string | null }[];
}

/** A pull: the file accounts to import, in the order of `accountIds`, and what to tell the person. */
export interface Pulled {
  files: FileAccount[];
  problems: string[];
}

export type BankImport = ReturnType<typeof createBankImport>;

/** What this device keeps for Bank Import. */
interface Kept {
  /** SimpleFIN's access URL (with its credentials); null when not connected. */
  access: string | null;
  /** The bank accounts as last listed, to show and link without asking SimpleFIN again. */
  accounts: Pick<BankAccount, 'id' | 'name' | 'org' | 'currency'>[];
  /** By budget path: each account of the budget linked to one bank account, by id. */
  links: Record<string, Record<string, string>>;
  /** By budget path and bank account id: when it was last imported from (Unix seconds). */
  imported: Record<string, Record<string, number>>;
}

const KEY = 'dd.bankImport';
const EMPTY: Kept = { access: null, accounts: [], links: {}, imported: {} };

/** Connected to SimpleFIN with `access`, listing `accounts`; links to bank accounts no longer listed are dropped. */
function connected(state: Kept, access: string, accounts: readonly BankAccount[]): Kept {
  const listed = accounts.map(({ id, name, org, currency }) => ({ id, name, org, currency }));
  const ids = new Set(listed.map((a) => a.id));
  const links = Object.fromEntries(
    Object.entries(state.links).map(([budget, l]) => [
      budget,
      Object.fromEntries(Object.entries(l).filter(([, bank]) => ids.has(bank))),
    ]),
  );
  return { ...state, access, accounts: listed, links };
}

/** The budget's links: its account id → bank account id. */
const linksOf = (state: Kept, budget: string): Record<string, string> => state.links[budget] ?? {};

/**
 * Links the budget's account `accountId` to the bank account `bankId`, or unlinks it (null). One to one: a bank account
 * linked here is unlinked from any other account of the budget.
 */
function linkAccount(state: Kept, budget: string, accountId: string, bankId: string | null): Kept {
  const mine = Object.fromEntries(
    Object.entries(linksOf(state, budget)).filter(([id, bank]) => id !== accountId && bank !== bankId),
  );
  if (bankId) mine[accountId] = bankId;
  return { ...state, links: { ...state.links, [budget]: mine } };
}

const DAY = 86400;

/**
 * Where a pull starts (Unix seconds, a UTC midnight): 30 days back for a bank account never imported from, else a week
 * before the last import (SimpleFIN advises overlapping), never more than 90 days back, SimpleFIN's limit.
 */
function pullStart(lastImported: number | null | undefined, now: number): number {
  const midnight = (s: number) => Math.floor(s / DAY) * DAY;
  const from = lastImported ? lastImported - 7 * DAY : now - 30 * DAY;
  return midnight(Math.max(from, now - 89 * DAY));
}

/**
 * Pulls the budget's linked bank accounts, the account `first` first, in one request. A bank account in another
 * currency than the budget's `currency` (ISO 4217) is left out, as are ones with nothing to import.
 */
async function pull(
  state: Kept,
  budget: string,
  currency: string | null,
  now: number,
  fetchFn: FetchLike,
  first?: string,
): Promise<Pulled> {
  if (!state.access) throw new BankProblem(BANK_WORDS.noLinks);
  const links = Object.entries(linksOf(state, budget)).sort(([a], [b]) => (a === first ? -1 : b === first ? 1 : 0));
  if (!links.length) throw new BankProblem(BANK_WORDS.noLinks);
  const banks = links.map(([, bank]) => bank);
  const start = Math.min(...banks.map((b) => pullStart(state.imported[budget]?.[b], now)));
  const got = await fetchAccounts(state.access, { startDate: start, accountIds: banks }, fetchFn);
  const problems = got.errors.map((e) => `SimpleFIN: ${e}`);
  const files: FileAccount[] = [];
  for (const bank of banks) {
    const known = state.accounts.find((a) => a.id === bank);
    const a = got.accounts.find((x) => x.id === bank);
    if (!a) {
      problems.push(
        `${known ? bankLabel(known) : 'A linked bank account'}: SimpleFIN didn’t send this account. Check it at SimpleFIN Bridge.`,
      );
      continue;
    }
    if (currency && /^[A-Z]{3}$/.test(a.currency) && a.currency !== currency) {
      problems.push(
        `${bankLabel(a)}: this account is in ${a.currency} and the budget is in ${currency}, so it was left out.`,
      );
      continue;
    }
    const file = bankFileAccount(a);
    if (!file.account.transactions.length)
      problems.push(`${bankLabel(a)}: no posted transactions since ${utcDay(start)}.`);
    else files.push(file);
  }
  return { files, problems };
}

const stateOf = (kept: Kept): BankState => ({
  connected: Boolean(kept.access),
  accounts(budget) {
    const links = Object.entries(linksOf(kept, budget));
    return kept.accounts.map((a) => ({
      id: a.id,
      label: bankLabel(a),
      linked: links.find(([, bank]) => bank === a.id)?.[0] ?? null,
    }));
  },
});

/** Bank Import on this device: one for both views, over what the host hands it. */
export function createBankImport({ store, fetch, clock }: BankHost) {
  const seconds = () => clock() / 1000;

  function read(): Kept {
    try {
      const raw = store?.getItem(KEY);
      if (!raw) return EMPTY;
      const s = JSON.parse(raw) as Partial<Kept>;
      return {
        access: typeof s.access === 'string' ? s.access : null,
        accounts: Array.isArray(s.accounts) ? s.accounts : [],
        links: s.links ?? {},
        imported: s.imported ?? {},
      };
    } catch {
      return EMPTY;
    }
  }

  /** Keeps `kept`; disconnected with nothing linked, nothing is kept at all. False when the browser won't keep it. */
  function write(kept: Kept): boolean {
    try {
      if (!store) return false;
      if (!kept.access && !Object.keys(kept.links).length) store.removeItem(KEY);
      else store.setItem(KEY, JSON.stringify(kept));
      return true;
    } catch {
      return false;
    }
  }

  return {
    state: () => stateOf(read()),

    /** Connects with a setup token: claims it, lists the bank accounts, and keeps both. Rejects with a BankProblem. */
    async connect(token: string): Promise<BankState> {
      const access = await claim(token, fetch);
      // The access URL is kept before anything else, so a token claimed is never lost to a later failure.
      const kept: Kept = { ...read(), access };
      if (!write(kept))
        throw new BankProblem(
          'This browser won’t keep the connection (a private window?). Open Dollar Duty in a normal window and try again with a new token.',
        );
      const got = await fetchAccounts(access, { balancesOnly: true }, fetch);
      const next = connected(kept, access, got.accounts);
      write(next);
      return stateOf(next);
    },

    /** Lists the bank accounts again (SimpleFIN counts it as one request). Rejects with a BankProblem. */
    async refresh(): Promise<BankState> {
      const kept = read();
      if (!kept.access) throw new BankProblem(BANK_WORDS.noLinks);
      const got = await fetchAccounts(kept.access, { balancesOnly: true }, fetch);
      const next = connected(kept, kept.access, got.accounts);
      write(next);
      return stateOf(next);
    },

    /** Forgets the connection and every link. SimpleFIN keeps the connection until the person removes it there. */
    disconnect(): BankState {
      write(EMPTY);
      return stateOf(EMPTY);
    },

    /** Links the budget's account `accountId` to the bank account `bankId`, or unlinks it (null). */
    link(budget: string, accountId: string, bankId: string | null): BankState {
      const next = linkAccount(read(), budget, accountId, bankId);
      write(next);
      return stateOf(next);
    },

    /**
     * Import from Bank: the budget's linked bank accounts, the account `first` first, for Import Transactions to start
     * each in the account it is linked to (desktop's remembered account, rememberAccount). It never rejects: what went
     * wrong comes back as problems for Import Transactions' results to show.
     */
    async pull(budget: string, currency: { locale: string }, first?: string): Promise<Pulled> {
      try {
        const iso = currencyOfFormats({ currencyLocale: currency.locale }) || null;
        const kept = read();
        const got = await pull(kept, budget, iso, seconds(), fetch, first);
        const links = linksOf(kept, budget);
        for (const f of got.files) {
          const accountId = Object.keys(links).find((id) => links[id] === f.account.bankAccountId);
          if (store && accountId) rememberAccount(store, budget, f.account, accountId);
        }
        return got;
      } catch (e) {
        return {
          files: [],
          problems: [e instanceof BankProblem ? e.message : 'Import from Bank didn’t work. Try again later.'],
        };
      }
    },

    /** After Import Transactions imported `file`: when it was pulled from a bank, the next pull starts from now (pullStart). */
    imported(budget: string, file: FileAccount): void {
      const bank = file.account.fromBank && file.account.bankAccountId;
      if (!bank) return;
      const kept = read();
      const imported = { ...kept.imported[budget], [bank]: Math.floor(seconds()) };
      write({ ...kept, imported: { ...kept.imported, [budget]: imported } });
    },
  };
}
