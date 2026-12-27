// Outside judge for the budget math: desktop's own CSV export.
//
// YNAB 4 → File → Export… → Export to CSV writes "<name> as of <date>-Budget.csv" (every month ×
// category: Budgeted, Outflows, Category Balance) and "…-Register.csv" (every transaction with its
// running balance). This harness loads the same budget folder as the phone does and compares every cell to the
// cent with the numbers Dollar Duty's screens show for it (src/engine/budget's readBudget): the Budget screen's budgeted,
// activity and available per category and month, and each account's balance.
//
// Usage: npx vite-node test/harness/math-judge.ts -- <budget folder copy> <Budget.csv> [<Register.csv>]
// The folder must be in the state desktop exported from (desktop writes to it on open).

import { readFileSync } from 'node:fs';
import { dayAt } from '../../src/engine/budget/model';
import { readBudget } from '../../src/engine/budget/view/view';
import { type Entity, openFolder } from '../../src/engine/sync';
import { nodeIO } from './node-io';

/** Desktop's built-in uncategorised row, spelled as the files spell it. */
const UNCATEGORIZED = 'Category/__Uncategorized__';
/** An amount the screen shows, in cents (paise), as parseMoney reads desktop's. */
const cents = (n: number) => Math.round(n * 100);

export function parseCsv(text: string): string[][] {
  text = text.replace(/^﻿/, '');
  const firstLine = text.slice(0, text.indexOf('\n'));
  const sep = firstLine.includes('\t') ? '\t' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** "₹1234.56", "-₹12.00", "(₹12.00)", "1234,56" → paise. */
export function parseMoney(s: string): number {
  const neg = /^\s*-|\(/.test(s);
  const digits = s.replace(/[^\d.,]/g, '');
  const normalized =
    /,\d{1,2}$/.test(digits) && !digits.includes('.') ? digits.replace(',', '.') : digits.replace(/,/g, '');
  const v = Math.round(parseFloat(normalized || '0') * 100);
  return neg ? -v : v;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function parseMonth(s: string): string | null {
  const t = s.toLowerCase();
  const y = /(\d{4})/.exec(t)?.[1];
  const named = MONTHS.findIndex((m) => t.includes(m));
  if (y && named >= 0) return `${y}-${String(named + 1).padStart(2, '0')}`;
  const iso = /(\d{4})-(\d{2})/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const mdY = /(\d{1,2})\/(\d{1,2})?\/?(\d{4})/.exec(t);
  return mdY ? `${mdY[3]}-${mdY[1].padStart(2, '0')}` : null;
}

/** Category name as desktop exports it; hidden categories are stored "<master> ` <name> ` <id>". */
function displayName(c: Entity): string {
  const n = String(c.name ?? '');
  const parts = n.split(' ` ');
  return parts.length >= 3 ? parts[1] : n;
}

/**
 * The judge itself, on desktop's CSV text, at the month the phone is in (`month`, "yyyy-mm"). The golden replay passes
 * a month fixed by the case, so a golden does not change as today's date does; `judgeMath` below passes today's.
 */
export async function judgeMathText(
  folder: string,
  budgetText: string,
  registerText: string | undefined,
  month: string,
) {
  const loaded = await openFolder(nodeIO, folder, { as: 'phone' });
  const shown = readBudget(loaded.entities, undefined, undefined, month);
  // Category and account names come from the folder as desktop wrote it; the numbers from what the screens show.
  const live = [...loaded.entities.values()].filter((e) => !e.isTombstone);
  const masters = new Map(live.filter((e) => e.entityType === 'masterCategory').map((m) => [m.entityId, m]));
  const byName = new Map<string, string[]>();
  for (const c of live.filter((e) => e.entityType === 'category')) {
    const master = masters.get(String(c.masterCategoryId));
    for (const key of [`${master?.name ?? ''}|${displayName(c)}`, `*|${displayName(c)}`, `*|${String(c.name ?? '')}`]) {
      byName.set(key, [...(byName.get(key) ?? []), c.entityId]);
    }
  }

  const problems: string[] = [];
  const rows = parseCsv(budgetText);
  const header = rows[0];
  const col = (name: string) => header.findIndex((h) => h.trim() === name);
  const [cMonth, cCat, cMaster, cSub, cBud, cOut, cBal] = [
    'Month',
    'Category',
    'Master Category',
    'Sub Category',
    'Budgeted',
    'Outflows',
    'Category Balance',
  ].map(col);
  const byMonth = new Map(shown.months.map((m) => [m.month, m]));
  let cells = 0;
  let olderThanShown = 0;
  let unmatched = 0;
  for (const r of rows.slice(1)) {
    const month = parseMonth(r[cMonth]);
    const m = month ? byMonth.get(month) : undefined;
    if (!m) {
      // The Budget screen shows the last 48 months; older ones are not on the phone to judge.
      if (month && shown.months.length && month < shown.months[0].month) olderThanShown++;
      else problems.push(`month ${r[cMonth]} not computed`);
      continue;
    }
    const masterName = r[cMaster] ?? '';
    const subName = r[cSub] ?? '';
    let ids = byName.get(`${masterName}|${subName}`) ?? byName.get(`*|${subName}`) ?? byName.get(`*|${r[cCat]}`);
    if (!subName && /uncategori[sz]ed/i.test(`${r[cCat]} ${masterName}`)) ids = [UNCATEGORIZED];
    const id = ids?.find((i) => i in m.categories);
    if (!id) {
      unmatched++;
      if (unmatched <= 5) problems.push(`no category for row ${r.join(' | ')}`);
      continue;
    }
    const [budgeted, activity, available] = m.categories[id];
    for (const [name, csv, ours] of [
      ['Budgeted', parseMoney(r[cBud]), cents(budgeted)],
      ['Outflows', parseMoney(r[cOut]), cents(-activity)],
      ['Category Balance', parseMoney(r[cBal]), cents(available)],
    ] as const) {
      cells++;
      // Desktop prints outflows either as a positive spend or as a negative amount; accept the sign it uses consistently.
      if (csv !== ours)
        problems.push(`${month} ${masterName}/${subName} ${name}: desktop ${csv / 100}, Dollar Duty ${ours / 100}`);
    }
  }

  let accountsChecked = 0;
  if (registerText) {
    const reg = parseCsv(registerText);
    const h = reg[0];
    const ci = (n: string) => h.findIndex((x) => x.trim() === n);
    const [rAcc, rOut, rIn] = [ci('Account'), ci('Outflow'), ci('Inflow')];
    const totals = new Map<string, number>();
    for (const r of reg.slice(1))
      totals.set(r[rAcc], (totals.get(r[rAcc]) ?? 0) + parseMoney(r[rIn]) - parseMoney(r[rOut]));
    // Accounts tab: each open account's working balance, cleared plus uncleared. Closed accounts aren't shown.
    const closed = new Set(
      live.filter((e) => e.entityType === 'account' && e.hidden).map((a) => String(a.accountName)),
    );
    for (const [name, total] of totals) {
      if (closed.has(name)) continue;
      const a = shown.accounts.find((x) => x.name === name);
      const ours = a ? cents(a.cleared + a.uncleared) : undefined;
      accountsChecked++;
      if (ours !== total)
        problems.push(
          `account ${name}: desktop ${total / 100}, Dollar Duty ${ours === undefined ? 'missing' : ours / 100}`,
        );
    }
  }
  return { cells, unmatched, olderThanShown, accountsChecked, problems, irregular: shown.irregular };
}

/** The judge as the Mac-side checks run it: at the month this machine's clock is in, the CSVs read from disk. */
export async function judgeMath(folder: string, budgetCsv: string, registerCsv?: string) {
  return judgeMathText(
    folder,
    readFileSync(budgetCsv, 'utf8'),
    registerCsv ? readFileSync(registerCsv, 'utf8') : undefined,
    dayAt(Date.now()).slice(0, 7),
  );
}

if (process.argv.some((a) => a.endsWith('.csv'))) {
  const [folder, budgetCsv, registerCsv] = process.argv.slice(2).filter((a) => a !== '--');
  const r = await judgeMath(folder, budgetCsv, registerCsv);
  console.log(
    `${r.cells} budget cells and ${r.accountsChecked} account balances compared; ${r.unmatched} rows unmatched; ${r.olderThanShown} rows older than the 48 months the phone shows; ${r.problems.length} problems`,
  );
  for (const p of r.problems.slice(0, 40)) console.log(`  ${p}`);
  if (r.irregular.length) console.log(`  inputs not in whole paise: ${r.irregular.slice(0, 5).join('; ')}`);
  process.exitCode = r.problems.length ? 1 : 0;
}
