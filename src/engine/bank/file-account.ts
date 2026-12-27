// A bank account's transactions as a file account, so Import Transactions takes a pull as it takes a file.
import { BANK_FITID } from '../budget/changes';
import type { RawAccount, RawTransaction } from '../core/import-file';
import type { FileAccount } from '../edit';
import type { BankAccount } from './simplefin';

/** "Chase · Checking". */
export const bankLabel = (a: Pick<BankAccount, 'name' | 'org'>) => (a.org ? `${a.org} · ${a.name}` : a.name);

/** A Unix time's day, in UTC, so every device reads the same day from it. */
export const utcDay = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);

const blank = (s: string | null | undefined) => (s?.trim() ? s.trim().replace(/\s+/g, ' ') : null);

/**
 * A bank account's posted transactions as a file account for Import Transactions: dates as UTC days, the bank's id as
 * the FITID, the payee SimpleFIN names (else the bank's description), the description as the memo when it says more.
 * Pending ones are left out: they come once posted. In date order, then by id, so a repeat pull numbers them the same.
 */
export function bankFileAccount(a: BankAccount): FileAccount {
  const transactions: RawTransaction[] = a.transactions
    .filter((t) => !t.pending && t.posted > 0 && Number.isFinite(Number(t.amount)))
    .map((t) => ({ t, date: utcDay(t.posted) }))
    .sort((x, y) => (x.date === y.date ? (x.t.id < y.t.id ? -1 : x.t.id > y.t.id ? 1 : 0) : x.date < y.date ? -1 : 1))
    .map(({ t, date }) => {
      const description = blank(t.description);
      const payee = blank(t.payee) ?? description ?? '';
      const memo = blank(t.memo) ?? (description && description !== payee ? description : null);
      return {
        date,
        amount: Number(t.amount),
        payee,
        memo,
        checkNumber: null,
        category: null,
        fitId: `${BANK_FITID}${t.id}`,
        lines: null,
      };
    });
  const account: RawAccount = {
    fid: 'SimpleFIN',
    bankAccountId: a.id,
    accountType: null,
    transactions,
    orders: [],
    fromBank: true,
  };
  return { fileName: 'SimpleFIN', kind: 'ofx', account, label: bankLabel(a) };
}
