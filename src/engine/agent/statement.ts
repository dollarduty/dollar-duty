// diff-statement: compare a bank statement (JSON rows, or CSV/QIF/OFX read with engine/edit's import parsing) against
// one account. It writes no transactions: it reports missing, duplicate, amount-mismatch and wrong-account rows, plus
// the opening + rows = closing check when the statement gives both balances. A CSV column map is kept per bank name
// in this device's sidecar.
import { type Currency, roundAmount } from '../budget/model';
import { type DateOrder, fromUnits, importKind, importRows, readFiles, startingChoices, unitsOf } from '../edit';
import type { AgentContext, StatementMap } from './types';
import { readSidecar, writeSidecar } from './sidecar';
import { parseSigned, requireView, resolveAccount, daysBetween } from './util';

export interface StatementRowInput {
  date: string;
  amount: string | number;
  payee?: string;
  memo?: string;
  category?: string;
  checkNumber?: string;
}

export interface DiffStatementInput {
  account: string;
  fileName?: string;
  text?: string;
  bytes?: number[];
  rows?: StatementRowInput[];
  openingBalance?: string | number;
  closingBalance?: string | number;
  bank?: string;
  map?: StatementMap | string;
}

interface ParsedStatement {
  rows: StatementRowInput[];
  openingBalance?: string | number;
  closingBalance?: string | number;
  source: 'json' | 'file';
  bank?: string;
}

export interface MissingRow {
  row: number;
  date: string;
  payee: string;
  amount: number;
  memo: string;
  category: string | null;
  reason: string;
}

export interface DuplicateRow {
  row: number;
  date: string;
  payee: string;
  amount: number;
  existingId: string;
  existingDate: string;
  existingPayee: string;
  existingAmount: number;
  reason: string;
}

export interface AmountMismatchRow {
  row: number;
  statementDate: string;
  statementPayee: string;
  statementAmount: number;
  existingId: string;
  existingDate: string;
  existingPayee: string;
  existingAmount: number;
  difference: number;
  reason: string;
}

export interface WrongAccountRow {
  row: number;
  date: string;
  payee: string;
  amount: number;
  existingId: string;
  accountId: string;
  accountName: string;
  existingDate: string;
  existingPayee: string;
  existingAmount: number;
  reason: string;
}

export interface BalanceCheck {
  opening: number;
  rowsTotal: number;
  expectedClosing: number;
  closing: number;
  matches: boolean;
  difference: number;
}

export interface DiffStatementResult {
  summary: string;
  account: { id: string; name: string };
  statement: { rows: number; source: string; bank: string | null; map?: StatementMap };
  missing: MissingRow[];
  duplicates: DuplicateRow[];
  amountMismatches: AmountMismatchRow[];
  wrongAccount: WrongAccountRow[];
  balanceCheck: BalanceCheck | null;
}

const MAP_KEYS = [
  'date',
  'payee',
  'category',
  'memo',
  'amount',
  'outflow',
  'inflow',
  'debit',
  'credit',
  'check',
  'dateOrder',
] as const;

function parseMap(raw: string | StatementMap): StatementMap {
  let object: unknown;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) throw new Error('The --map value is empty.');
    if (text.startsWith('{')) {
      try {
        object = JSON.parse(text);
      } catch {
        throw new Error('--map is not valid JSON.');
      }
    } else {
      const entries = text.split(',').map((part) => {
        const at = part.indexOf('=');
        if (at < 0) throw new Error('Use --map as JSON {"date":"Date","amount":"Amount"} or date=Date,amount=Amount.');
        return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const;
      });
      object = Object.fromEntries(entries);
    }
  } else object = raw;
  if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error('--map must name columns.');
  const out: Partial<StatementMap> & Record<string, unknown> = {};
  for (const [key, value] of Object.entries(object as Record<string, unknown>)) {
    if (!(MAP_KEYS as readonly string[]).includes(key))
      throw new Error(`Unknown column map field: ${key} (known: ${MAP_KEYS.join(', ')})`);
    if (value === undefined || value === null || value === '') continue;
    if (key === 'dateOrder') {
      const order = String(value).toUpperCase();
      if (order !== 'DMY' && order !== 'MDY' && order !== 'YMD') throw new Error('dateOrder must be DMY, MDY or YMD.');
      out.dateOrder = order as DateOrder;
    } else out[key] = String(value);
  }
  if (!out.date) throw new Error('A column map needs date.');
  if (!out.amount && !out.outflow && !out.inflow && !out.debit && !out.credit)
    throw new Error('A column map needs amount, outflow/inflow or debit/credit.');
  return out as StatementMap;
}

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === sep && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function quoteCsv(value: string, sep: string): string {
  return /["\r\n]/.test(value) || value.includes(sep) ? `"${value.replaceAll('"', '""')}"` : value;
}

function csvDetails(text: string): { sep: string; header: string[]; lines: string[] } {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const first = lines.shift() ?? '';
  const sep = first.includes(',') ? ',' : first.includes(';') ? ';' : first.includes('\t') ? '\t' : ',';
  return { sep, header: splitCsvLine(first, sep), lines: lines.filter((l) => l.trim()) };
}

function detectCsvMap(text: string): StatementMap | null {
  const { header } = csvDetails(text);
  const norm = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '));
  const pick = (...names: string[]) => {
    for (const n of names) {
      const i = norm.indexOf(n);
      if (i >= 0) return header[i];
    }
    return undefined;
  };
  const date = pick('date', 'posted date', 'transaction date', 'posting date');
  if (!date) return null;
  const payee = pick('payee', 'description', 'name', 'merchant', 'details');
  const category = pick('category');
  const memo = pick('memo', 'notes', 'note', 'reference');
  const check = pick('check', 'check number', 'number', 'ref');
  const amount = pick('amount', 'value');
  const outflow = pick('outflow', 'withdrawal', 'money out');
  const inflow = pick('inflow', 'deposit', 'money in');
  const debit = pick('debit');
  const credit = pick('credit');
  const map: StatementMap = { date };
  if (payee) map.payee = payee;
  if (category) map.category = category;
  if (memo) map.memo = memo;
  if (check) map.check = check;
  if (amount) map.amount = amount;
  else if (outflow || inflow) {
    if (outflow) map.outflow = outflow;
    if (inflow) map.inflow = inflow;
  } else if (debit || credit) {
    if (debit) map.debit = debit;
    if (credit) map.credit = credit;
  } else return null;
  return map;
}

function srcIndex(header: string[], name: string | undefined): number {
  if (!name) return -1;
  const wanted = name.trim().toLowerCase();
  return header.findIndex((h) => h.trim().toLowerCase() === wanted);
}

function transformCsv(text: string, map: StatementMap): string {
  const { sep, header, lines } = csvDetails(text);
  const dateAt = srcIndex(header, map.date);
  if (dateAt < 0) throw new Error(`The CSV has no column “${map.date}” for date.`);
  const payeeAt = srcIndex(header, map.payee);
  const categoryAt = srcIndex(header, map.category);
  const memoAt = srcIndex(header, map.memo);
  const checkAt = srcIndex(header, map.check);
  const useOutflow = Boolean(map.outflow || map.inflow || map.debit || map.credit);
  const amountAt = srcIndex(header, map.amount);
  const outflowAt = srcIndex(header, map.outflow ?? map.debit);
  const inflowAt = srcIndex(header, map.inflow ?? map.credit);
  if (!useOutflow && amountAt < 0) throw new Error(`The CSV has no column “${map.amount ?? ''}” for amount.`);
  if (useOutflow && outflowAt < 0 && inflowAt < 0)
    throw new Error('The CSV has no debit/credit or outflow/inflow column.');
  const outHeader = useOutflow
    ? ['Date', 'Payee', 'Category', 'Memo', 'Outflow', 'Inflow', 'Check']
    : ['Date', 'Payee', 'Category', 'Memo', 'Amount', 'Check'];
  const rows = [outHeader.join(sep)];
  for (const line of lines) {
    const v = splitCsvLine(line, sep);
    const cell = (i: number) => (i >= 0 ? (v[i] ?? '') : '');
    const vals = useOutflow
      ? [cell(dateAt), cell(payeeAt), cell(categoryAt), cell(memoAt), cell(outflowAt), cell(inflowAt), cell(checkAt)]
      : [cell(dateAt), cell(payeeAt), cell(categoryAt), cell(memoAt), cell(amountAt), cell(checkAt)];
    rows.push(vals.map((x) => quoteCsv(x, sep)).join(sep));
  }
  return `${rows.join('\n')}\n`;
}

function parseJsonStatement(text: string): ParsedStatement {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('The statement JSON could not be read.');
  }
  let rows: unknown;
  let openingBalance: string | number | undefined;
  let closingBalance: string | number | undefined;
  if (Array.isArray(data)) rows = data;
  else if (data && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    rows = o.rows ?? o.transactions;
    if (o.openingBalance !== undefined) openingBalance = o.openingBalance as string | number;
    else if (o.opening !== undefined) openingBalance = o.opening as string | number;
    if (o.closingBalance !== undefined) closingBalance = o.closingBalance as string | number;
    else if (o.closing !== undefined) closingBalance = o.closing as string | number;
  }
  if (!Array.isArray(rows))
    throw new Error('The statement JSON must be an array of rows, or an object with a rows array.');
  return { rows: rows as StatementRowInput[], openingBalance, closingBalance, source: 'json' };
}

function parseStatementFile(
  input: DiffStatementInput,
  view: ReturnType<typeof requireView>,
  sidecar: Record<string, StatementMap>,
): Promise<{ parsed: ParsedStatement; map?: StatementMap; mapChanged: boolean }> {
  let fileName = input.fileName ?? 'statement';
  let ext = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase();
  const bytes = input.bytes ? Uint8Array.from(input.bytes) : new TextEncoder().encode(input.text ?? '');
  const decodedStart = new TextDecoder().decode(bytes).trimStart();
  const isJson = ext === 'json' || (!ext && /^[[{]/.test(decodedStart));
  if (isJson) {
    const text = input.text ?? new TextDecoder().decode(bytes);
    return Promise.resolve({ parsed: parseJsonStatement(text), mapChanged: false });
  }
  if (!ext && !decodedStart.includes('\u0000')) {
    fileName = `${fileName}.csv`;
    ext = 'csv';
  }
  const kind = importKind(fileName);
  if (!kind) throw new Error(`Statement files can be JSON, CSV, QIF, OFX or QFX; .${ext ?? ''} is not supported.`);
  const bank = (input.bank ?? fileName.replace(/\.[^.]+$/, '')).trim() || 'statement';
  let map: StatementMap | undefined;
  let mapChanged = false;
  if (kind === 'csv') {
    const rawText = input.text ?? new TextDecoder().decode(bytes);
    const saved = sidecar[bank];
    let chosen: StatementMap | null = null;
    if (input.map !== undefined) chosen = parseMap(input.map);
    else if (saved) chosen = saved;
    else chosen = detectCsvMap(rawText);
    if (chosen) {
      map = chosen;
      if (!saved || JSON.stringify(saved) !== JSON.stringify(chosen)) mapChanged = true;
    }
  }
  let fileBytes = bytes;
  let workName = fileName;
  if (kind === 'csv' && map) {
    const rawText = input.text ?? new TextDecoder().decode(bytes);
    fileBytes = new TextEncoder().encode(transformCsv(rawText, map));
    workName = fileName.toLowerCase().endsWith('.csv') ? fileName : `${fileName}.csv`;
  }
  const read = readFiles([{ name: workName, bytes: fileBytes }], view.currency.digits);
  if (read.problems.length) throw new Error(read.problems.join(' '));
  if (!read.accounts.length) throw new Error('The statement file has no transactions.');
  if (read.accounts.length > 1)
    throw new Error('The statement file has more than one account; split it into one file per account.');
  const accountFile = read.accounts[0];
  const choices = startingChoices(accountFile, view.currency.dateLocale);
  if (map?.dateOrder) choices.order = map.dateOrder;
  const rows = importRows(accountFile.account, accountFile.kind, choices, view.currency.locale, view.currency.digits);
  if (!rows) throw new Error('The statement dates could not be read in this date order.');
  return Promise.resolve({
    parsed: {
      rows: rows.map((r) => ({
        date: r.date,
        amount: r.amount,
        payee: r.payee,
        memo: r.memo ?? '',
        category: r.category ?? undefined,
        checkNumber: r.checkNumber ?? undefined,
      })),
      source: 'file',
      bank,
    },
    map,
    mapChanged,
  });
}

export async function diffStatement(ctx: AgentContext, input: DiffStatementInput): Promise<DiffStatementResult> {
  const view = requireView(ctx);
  const account = resolveAccount(view, input.account);
  const sidecar = await readSidecar(ctx);
  const currency = view.currency;
  const digits = currency.digits;
  let parsed: ParsedStatement;
  let savedMap: StatementMap | undefined;
  let mapChanged = false;
  if (input.rows) {
    parsed = {
      rows: input.rows,
      source: 'json',
      openingBalance: input.openingBalance,
      closingBalance: input.closingBalance,
    };
  } else {
    const out = await parseStatementFile(input, view, sidecar.statementMaps);
    parsed = {
      ...out.parsed,
      ...(out.parsed.openingBalance === undefined &&
        input.openingBalance !== undefined && { openingBalance: input.openingBalance }),
      ...(out.parsed.closingBalance === undefined &&
        input.closingBalance !== undefined && { closingBalance: input.closingBalance }),
    };
    savedMap = out.map;
    mapChanged = out.mapChanged;
    if (savedMap && mapChanged && parsed.bank) {
      sidecar.statementMaps[parsed.bank] = savedMap;
      await writeSidecar(ctx, sidecar);
    }
  }

  const rows = parsed.rows.map((row, i) => {
    if (!row || typeof row !== 'object') throw new Error(`Statement row ${i + 1}: expected an object.`);
    return {
      row: i + 1,
      date: String(row.date ?? '').trim(),
      amount: parseSigned(row.amount, currency, `statement row ${i + 1} amount`),
      payee: String(row.payee ?? '').trim(),
      memo: String(row.memo ?? '').trim(),
      category: row.category === undefined || row.category === null ? null : String(row.category),
      checkNumber: row.checkNumber === undefined || row.checkNumber === null ? '' : String(row.checkNumber),
    };
  });
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new Error(`Statement row ${r.row}: invalid date “${r.date}”.`);
  }

  const all = ctx.budget.ledger().transactions;
  const accountRows = all.filter((r) => r.accountId === account.id);
  const otherRows = all.filter((r) => r.accountId !== account.id);
  const usedAccount = new Set<string>();
  const usedOther = new Set<string>();
  const keyOf = (date: string, amount: number) => `${date}|${unitsOf(roundAmount(amount, digits), digits)}`;
  const byAccount = new Map<string, typeof accountRows>();
  for (const r of accountRows) {
    const k = keyOf(r.date, r.amount);
    const list = byAccount.get(k) ?? [];
    list.push(r);
    byAccount.set(k, list);
  }
  const byOther = new Map<string, typeof otherRows>();
  for (const r of otherRows) {
    const k = keyOf(r.date, r.amount);
    const list = byOther.get(k) ?? [];
    list.push(r);
    byOther.set(k, list);
  }
  const missing: MissingRow[] = [];
  const duplicates: DuplicateRow[] = [];
  const amountMismatches: AmountMismatchRow[] = [];
  const wrongAccount: WrongAccountRow[] = [];
  for (const s of rows) {
    const key = keyOf(s.date, s.amount);
    const exact = (byAccount.get(key) ?? []).find((r) => !usedAccount.has(r.id));
    if (exact) {
      usedAccount.add(exact.id);
      duplicates.push({
        row: s.row,
        date: s.date,
        payee: s.payee,
        amount: s.amount,
        existingId: exact.id,
        existingDate: exact.date,
        existingPayee: exact.payee,
        existingAmount: exact.amount,
        reason: `already in ${account.name} as transaction ${exact.id}`,
      });
      continue;
    }
    const wrong = (byOther.get(key) ?? []).find((r) => !usedOther.has(r.id));
    if (wrong) {
      usedOther.add(wrong.id);
      wrongAccount.push({
        row: s.row,
        date: s.date,
        payee: s.payee,
        amount: s.amount,
        existingId: wrong.id,
        accountId: wrong.accountId,
        accountName: wrong.accountName,
        existingDate: wrong.date,
        existingPayee: wrong.payee,
        existingAmount: wrong.amount,
        reason: `same date and amount is in ${wrong.accountName} as transaction ${wrong.id}, not ${account.name}`,
      });
      continue;
    }
    const samePayee = (r: (typeof accountRows)[number]) =>
      s.payee !== '' && r.payee.toLowerCase() === s.payee.toLowerCase();
    const sameDayUnused = accountRows.filter((r) => !usedAccount.has(r.id) && r.date === s.date);
    const nearUnused = accountRows.filter(
      (r) => !usedAccount.has(r.id) && samePayee(r) && Math.abs(daysBetween(r.date, s.date)) <= 3,
    );
    const mismatch = sameDayUnused.find(samePayee) ?? sameDayUnused[0] ?? nearUnused[0];
    if (mismatch) {
      usedAccount.add(mismatch.id);
      amountMismatches.push({
        row: s.row,
        statementDate: s.date,
        statementPayee: s.payee,
        statementAmount: s.amount,
        existingId: mismatch.id,
        existingDate: mismatch.date,
        existingPayee: mismatch.payee,
        existingAmount: mismatch.amount,
        difference: roundAmount(s.amount - mismatch.amount, digits),
        reason: `the account has transaction ${mismatch.id} on ${mismatch.date} (${mismatch.payee || 'no payee'}) for ${currency.format(mismatch.amount)}, not ${currency.format(s.amount)}`,
      });
      continue;
    }
    missing.push({
      row: s.row,
      date: s.date,
      payee: s.payee,
      amount: s.amount,
      memo: s.memo,
      category: s.category,
      reason: `not in ${account.name}`,
    });
  }

  let balanceCheck: BalanceCheck | null = null;
  if (parsed.openingBalance !== undefined && parsed.closingBalance !== undefined) {
    const opening = parseSigned(parsed.openingBalance, currency, 'opening balance');
    const closing = parseSigned(parsed.closingBalance, currency, 'closing balance');
    const totalUnits = rows.reduce((sum, r) => sum + unitsOf(r.amount, digits), 0);
    const expectedUnits = unitsOf(opening, digits) + totalUnits;
    const expectedClosing = fromUnits(expectedUnits, digits);
    const closingUnits = unitsOf(closing, digits);
    balanceCheck = {
      opening,
      rowsTotal: fromUnits(totalUnits, digits),
      expectedClosing,
      closing,
      matches: closingUnits === expectedUnits,
      difference: fromUnits(closingUnits - expectedUnits, digits),
    };
  }

  const f = currency.format;
  const lines = [`${account.name}: ${rows.length} statement row${rows.length === 1 ? '' : 's'}`];
  lines.push(`Missing (${missing.length}):${missing.length ? '' : ' none'}`);
  for (const m of missing)
    lines.push(`  row ${m.row}: ${m.date} ${m.payee || '(no payee)'} ${f(m.amount)} — ${m.reason}`);
  lines.push(`Duplicate (${duplicates.length}):${duplicates.length ? '' : ' none'}`);
  for (const d of duplicates)
    lines.push(`  row ${d.row}: ${d.date} ${d.payee || '(no payee)'} ${f(d.amount)} — ${d.reason}`);
  lines.push(`Amount mismatch (${amountMismatches.length}):${amountMismatches.length ? '' : ' none'}`);
  for (const m of amountMismatches)
    lines.push(
      `  row ${m.row}: ${m.statementDate} ${m.statementPayee || '(no payee)'} ${f(m.statementAmount)} vs ${f(m.existingAmount)} (${f(m.difference)} difference) — ${m.reason}`,
    );
  lines.push(`Wrong account (${wrongAccount.length}):${wrongAccount.length ? '' : ' none'}`);
  for (const w of wrongAccount)
    lines.push(`  row ${w.row}: ${w.date} ${w.payee || '(no payee)'} ${f(w.amount)} — ${w.reason}`);
  if (balanceCheck) {
    lines.push(
      `Balance check: opening ${f(balanceCheck.opening)} + rows ${f(balanceCheck.rowsTotal)} = ${f(balanceCheck.expectedClosing)}; closing ${f(balanceCheck.closing)} — ${
        balanceCheck.matches ? 'matches' : `off by ${f(balanceCheck.difference)}`
      }`,
    );
  }
  return {
    summary: lines.join('\n'),
    account: { id: account.id, name: account.name },
    statement: {
      rows: rows.length,
      source: parsed.source,
      bank: parsed.bank ?? null,
      ...(savedMap && { map: savedMap }),
    },
    missing,
    duplicates,
    amountMismatches,
    wrongAccount,
    balanceCheck,
  };
}

export type { Currency };
