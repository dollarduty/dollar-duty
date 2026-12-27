// How each register (an account, or All accounts) is shown, as YNAB 4 keeps it for each: the columns
// that can be turned off (at first, Flag, Cleared and Memo on, Check and Running
// Balance off), and whether reconciled transactions show (at first they do). On under new YNAB's rules too, though its own
// register starts with them hidden: one that leaves rows out unasked looks like missing data. Kept in this
// browser, not in the budget, as desktop keeps them on its computer.
import { createContext, useContext, useMemo, useState } from 'react';

export interface Columns {
  /** Each transaction's flag, and the menu that sets it. */
  flag: boolean;
  /** The Cleared column. */
  cleared: boolean;
  /** The Check column: each transaction's check number. */
  check: boolean;
  /** The Memo column; a narrow window drops it whatever this says. */
  memo: boolean;
  /** The Running Balance column; an account's register only, as desktop offers it. */
  balance: boolean;
  /** Reconciled transactions are shown. Not a column: desktop's toolbar toggle, kept with them. */
  reconciled: boolean;
}

/** The columns the register menu turns on and off, in the order it lists them, desktop's. */
export const CHOOSABLE: { key: Exclude<keyof Columns, 'reconciled'>; name: string; accountOnly?: true }[] = [
  { key: 'flag', name: 'Flag' },
  { key: 'cleared', name: 'Cleared' },
  { key: 'check', name: 'Check Number' },
  { key: 'memo', name: 'Memo' },
  { key: 'balance', name: 'Running Balance', accountOnly: true },
];

export const DEFAULT: Columns = {
  flag: true,
  cleared: true,
  check: false,
  memo: true,
  balance: false,
  reconciled: true,
};

const KEY = 'dd.desktop.registerColumns';
/** The columns "every register" was last given, under the registers' own. */
const EVERY = '*';

type Saved = Record<string, Partial<Columns>>;

function read(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  } catch {
    return {};
  }
}

function write(all: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Not remembered past this page; the register still shows it.
  }
}

/** A register's settings in `saved`: its own, over those every register was given, over desktop's defaults. */
export function columnsOf(saved: Saved, register: string): Columns {
  return { ...DEFAULT, ...saved[EVERY], ...saved[register] };
}

/**
 * Desktop's "apply to all accounts": `columns`' choice of
 * columns for every register, each keeping whether it shows reconciled transactions. All accounts keeps its own
 * Running Balance choice, as desktop leaves it out there.
 */
export function everyRegister(saved: Saved, columns: Columns): Saved {
  const { reconciled: _, ...chosen } = columns;
  const out: Saved = { [EVERY]: chosen };
  for (const [register, own] of Object.entries(saved)) {
    if (register === EVERY) continue;
    const kept: Partial<Columns> = {};
    if (own.reconciled !== undefined) kept.reconciled = own.reconciled;
    if (register === 'all' && own.balance !== undefined) kept.balance = own.balance;
    out[register] = kept;
  }
  return out;
}

/** A register's settings; a way to change them; and one to give every register its choice of columns. This browser remembers them. */
export function useRegisterColumns(register: string): [Columns, (next: Columns) => void, () => void] {
  const [saved, setSaved] = useState<Saved>(read);
  // The same object until a setting or the register changes: every row reads the columns, and a new object draws them all again.
  const columns = useMemo(() => columnsOf(saved, register), [saved, register]);
  const keep = (all: Saved) => {
    setSaved(all);
    write(all);
  };
  return [columns, (next) => keep({ ...saved, [register]: next }), () => keep(everyRegister(saved, columns))];
}

/** The columns a register draws: its settings, less Memo in a narrow window and Running Balance in All accounts. */
export function drawn(columns: Columns, all: boolean, narrow: boolean): Columns {
  return { ...columns, memo: columns.memo && !narrow, balance: columns.balance && !all };
}

export const ColumnsContext = createContext<Columns>(DEFAULT);
/** The columns the register a row is in draws. */
export const useColumns = () => useContext(ColumnsContext);

/** The running balance of each transaction of the register, by id, while its Running Balance column shows. */
export const BalancesContext = createContext<Record<string, number>>({});
