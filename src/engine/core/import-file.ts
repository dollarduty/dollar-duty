// Reads a bank's QIF, OFX/QFX or CSV file into accounts and transactions. It knows nothing of the budget, and it
// refuses a date or an amount it can't be sure of. The rules: docs/engine-spec/import-files.md.

export type DateOrder = 'DMY' | 'MDY' | 'YMD';
export type ImportKind = 'qif' | 'ofx' | 'csv';

/** In the order they are offered. */
export const DATE_ORDERS: readonly DateOrder[] = ['DMY', 'MDY', 'YMD'];

export interface RawLine {
  category: string | null;
  memo: string | null;
  amount: number;
}

export interface RawTransaction {
  /** QIF and CSV: as written, since the file doesn't say which part is the day. OFX: yyyy-mm-dd. */
  date: string;
  amount: number;
  payee: string;
  memo: string | null;
  checkNumber: string | null;
  category: string | null;
  fitId: string | null;
  lines: RawLine[] | null;
}

export interface RawAccount {
  fid: string | null;
  bankAccountId: string | null;
  accountType: string | null;
  transactions: RawTransaction[];
  /** The date orders in which every date of the file is a real day. Empty for OFX, whose dates are certain. */
  orders: DateOrder[];
  /** Never set here. */
  fromBank?: boolean;
}

export interface ImportFile {
  kind: ImportKind;
  accounts: RawAccount[];
  emptyAccounts: number;
}

/** A file that can't be imported; the message is for the user. */
export class ImportProblem extends Error {
  name = 'ImportProblem';
}

/** What each format's reader hands back. `problem` says why there are no accounts, when the format knows better. */
interface Contents {
  accounts: RawAccount[];
  problem?: string;
}

/** Files are read to the most decimal places a currency has here; the budget's own rounding comes later. */
const FILE_DIGITS = 3;

const NOTHING_READ =
  'Nothing in this file could be read. It may be empty or damaged: download it from your bank again.';
const NO_TRANSACTIONS = 'There are no transactions in this file.';
const UNKNOWN_DATES = 'The dates in this file are not in a format Dollar Duty knows.';
const ONLY_INVESTMENTS =
  'This file only has investment records, such as share trades, which a YNAB4 budget can’t hold.';
const NO_COLUMNS =
  'The first line of a CSV file must name its columns: Date, Payee, Category, Memo, Outflow and Inflow.';

// ---- The file as a whole ----

const KIND_OF_EXTENSION = new Map<string, ImportKind>([
  ['qif', 'qif'],
  ['ofx', 'ofx'],
  ['qfx', 'ofx'],
  ['csv', 'csv'],
]);

export function importKind(fileName: string): ImportKind | null {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1] ?? '';
  return KIND_OF_EXTENSION.get(extension.toLowerCase()) ?? null;
}

export function decodeImportFile(bytes: Uint8Array, kind: ImportKind): string {
  const encoding = kind === 'ofx' ? ofxEncoding(bytes) : 'utf-8';
  return decoderFor(encoding).decode(bytes);
}

/** `currencyDigits`: the budget's decimal places, which tell thousands from decimals in "1,234". */
export function readImportFile(text: string, kind: ImportKind, currencyDigits = 2): ImportFile {
  const { accounts: found, problem } = READERS[kind](text, currencyDigits);
  const accounts = found.filter((account) => account.transactions.length > 0);
  if (accounts.length === 0) {
    throw new ImportProblem(problem ?? (found.length > 0 ? NO_TRANSACTIONS : NOTHING_READ));
  }

  if (kind !== 'ofx') {
    const orders = possibleOrders(accounts);
    if (orders.length === 0) throw new ImportProblem(UNKNOWN_DATES);
    for (const account of accounts) account.orders = [...orders];
  }
  return { kind, accounts, emptyAccounts: found.length - accounts.length };
}

const READERS: Record<ImportKind, (text: string, currencyDigits: number) => Contents> = {
  qif: readQif,
  ofx: readOfx,
  csv: readCsv,
};

export function accountLabel(account: Pick<RawAccount, 'accountType' | 'bankAccountId'>): string {
  const number = account.bankAccountId ? `********${account.bankAccountId.slice(-4)}` : null;
  return [account.accountType, number].filter(Boolean).join(': ') || 'this file';
}

function decoderFor(encoding: string): TextDecoder {
  try {
    return new TextDecoder(encoding);
  } catch {
    return new TextDecoder('utf-8');
  }
}

function textLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

function orNull(text: string | undefined): string | null {
  return text ? text : null;
}

// ---- Dates ----

export function dateOf(transaction: RawTransaction, kind: ImportKind, order: DateOrder): string | null {
  return kind === 'ofx' ? transaction.date : parseDate(transaction.date, order);
}

export function defaultOrder(orders: readonly DateOrder[], budgetOrder: DateOrder): DateOrder {
  return orders.includes(budgetOrder) ? budgetOrder : (orders[0] ?? budgetOrder);
}

export function parseDate(raw: string, order: DateOrder): string | null {
  const parts = dateParts(raw.replace(/\s\d{1,2}:\d{2}.*$/s, '').trim(), order);
  if (!parts) return null;

  const part = (letter: string) => parts[order.indexOf(letter)];
  const year = fullYear(part('Y'));
  const month = Number(part('M'));
  const day = Number(part('D'));
  if (year < 1000 || year > 3000 || month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return `${year}-${twoDigits(month)}-${twoDigits(day)}`;
}

/** The three parts as they stand in the text, or null when it doesn't have three. */
function dateParts(text: string, order: DateOrder): string[] | null {
  if (/^(\d{6}|\d{8})$/.test(text)) {
    const yearLength = text.length - 4;
    let at = 0;
    return [...order].map((letter) => {
      const start = at;
      at += letter === 'Y' ? yearLength : 2;
      return text.slice(start, at);
    });
  }
  const parts = text.split(/[/.\-']/).map((part) => part.trim());
  return parts.length === 3 && parts.every((part) => /^\d{1,4}$/.test(part)) ? parts : null;
}

function fullYear(written: string): number {
  const year = Number(written);
  if (written.length > 2) return year;
  return year > 70 ? 1900 + year : 2000 + year;
}

function daysInMonth(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function twoDigits(n: number): string {
  return String(n).padStart(2, '0');
}

function possibleOrders(accounts: RawAccount[]): DateOrder[] {
  // A file repeats its dates a lot, so each one is tried once.
  const dates = [...new Set(accounts.flatMap((account) => account.transactions.map((t) => t.date)))];
  return DATE_ORDERS.filter((order) => dates.every((date) => parseDate(date, order) !== null));
}

// ---- Amounts ----

/** To `digits` decimal places, in a currency that has `currencyDigits`. */
export function parseAmount(raw: string, digits: number, currencyDigits = digits): number {
  const trimmed = raw.trim();
  const inBrackets = trimmed.startsWith('(') && trimmed.endsWith(')');
  const text = inBrackets ? trimmed.slice(1, -1).trim() : trimmed;

  const firstDigit = text.search(/\d/);
  if (firstDigit < 0) return NaN;
  const hasMinus = text.slice(0, firstDigit).includes('-') || text.endsWith('-');

  const figures = text.replace(/[^\d.,]/g, '');
  const point = decimalPointAt(figures, currencyDigits);
  const whole = figures.slice(0, point).replace(/[.,]/g, '');
  const fraction = figures.slice(point + 1);

  // Rounded on the written digits: as a binary number 1.005 is a little less than it says, and would round down.
  const kept = Number(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  const size = (kept + (fraction.charAt(digits) >= '5' ? 1 : 0)) / 10 ** digits;
  return hasMinus !== inBrackets && size !== 0 ? -size : size;
}

/** Where the decimal point is in digits, dots and commas; the end of the text when there is none. */
function decimalPointAt(figures: string, currencyDigits: number): number {
  const separators = figures.replace(/\d/g, '');
  const last = Math.max(figures.lastIndexOf('.'), figures.lastIndexOf(','));
  const onlyThousands =
    separators.length === 1
      ? currencyDigits < 3 && /^[1-9]\d{0,2}[.,]\d{3}$/.test(figures)
      : new Set(separators).size === 1;
  return last < 0 || onlyThousands ? figures.length : last;
}

/** For the formats where an amount that isn't a number counts as nothing. */
function amountOrZero(raw: string, currencyDigits: number): number {
  return parseAmount(raw, FILE_DIGITS, currencyDigits) || 0;
}

// ---- QIF ----

const QIF_ACCOUNT_TYPES = new Map([
  ['bank', 'Bank'],
  ['cc', 'Credit Card'],
  ['ccard', 'Credit Card'],
  ['cash', 'Cash'],
  ['oth a', 'Other Assets'],
  ['oth l', 'Other Liabilities'],
]);

/** A line's first character says what it is. */
interface QifLine {
  code: string;
  value: string;
}

/** What follows one `!Type:` line. */
interface QifSection {
  /** Null for a type that isn't an account we can read, such as investments. */
  accountType: string | null;
  bankAccountId: string | null;
  lines: QifLine[];
}

function readQif(text: string, currencyDigits: number): Contents {
  const sections = qifSections(qifLines(text));
  const accounts = sections
    .filter((section, i) => section.accountType !== null && sections[i + 1]?.accountType !== null)
    .map(
      (section): RawAccount => ({
        fid: null,
        bankAccountId: section.bankAccountId,
        accountType: section.accountType,
        transactions: qifRecords(section.lines)
          .map((record) => qifTransaction(record, currencyDigits))
          .filter((transaction) => transaction.date !== ''),
        orders: [],
      }),
    );
  const onlyUnknown = accounts.length === 0 && sections.some((section) => section.accountType === null);
  return { accounts, problem: onlyUnknown ? ONLY_INVESTMENTS : undefined };
}

function qifLines(text: string): QifLine[] {
  return textLines(text)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line) => ({ code: line[0], value: line.slice(1).trim() }));
}

function qifSections(lines: QifLine[]): QifSection[] {
  const typeOf = (line: QifLine) => (line.code === '!' ? /^type:(.*)$/i.exec(line.value)?.[1].trim() : undefined);

  const sections: QifSection[] = [];
  if (!lines.some((line) => typeOf(line) !== undefined)) {
    sections.push({ accountType: 'Bank', bankAccountId: null, lines: [] });
  }

  let describing = false;
  let describedNumber: string | null = null;
  for (const line of lines) {
    const type = typeOf(line);
    if (type !== undefined) {
      const accountType = QIF_ACCOUNT_TYPES.get(type.toLowerCase()) ?? null;
      sections.push({ accountType, bankAccountId: describedNumber, lines: [] });
      describing = false;
      describedNumber = null;
    } else if (line.code === '!') {
      describing = line.value.toLowerCase() === 'account';
      if (describing) describedNumber = null;
    } else if (describing) {
      if (line.code === 'N') describedNumber = orNull(line.value);
    } else {
      sections[sections.length - 1]?.lines.push(line);
    }
  }
  return sections;
}

/** The lines of each transaction. What follows the last `^` was cut off, and is left out. */
function qifRecords(lines: QifLine[]): QifLine[][] {
  const records: QifLine[][] = [];
  let record: QifLine[] = [];
  for (const line of lines) {
    if (line.code === '^') {
      records.push(record);
      record = [];
    } else {
      record.push(line);
    }
  }
  return records;
}

function qifTransaction(record: QifLine[], currencyDigits: number): RawTransaction {
  const transaction: RawTransaction = {
    date: '',
    amount: 0,
    payee: '',
    memo: null,
    checkNumber: null,
    category: null,
    fitId: null,
    lines: null,
  };
  let openLine: RawLine | null = null;
  /** The split line being read, started if there is none. */
  const splitLine = (): RawLine => {
    if (!openLine) {
      openLine = { category: null, memo: null, amount: 0 };
      transaction.lines ??= [];
      transaction.lines.push(openLine);
    }
    return openLine;
  };

  for (const { code, value } of record) {
    switch (code) {
      case 'D':
        transaction.date = value;
        break;
      case 'T':
        transaction.amount = amountOrZero(value, currencyDigits);
        break;
      case 'N':
        transaction.checkNumber = orNull(value);
        break;
      case 'P':
        transaction.payee = value;
        break;
      case 'M':
        transaction.memo = orNull(value);
        break;
      case 'L':
        if (!transaction.lines) transaction.category = orNull(value);
        break;
      case 'S':
        splitLine().category = orNull(value);
        break;
      case 'E':
        splitLine().memo = orNull(value);
        break;
      case '$':
        splitLine().amount = amountOrZero(value, currencyDigits);
        openLine = null;
        break;
    }
  }
  return transaction;
}

// ---- OFX and QFX ----

const OFX_HEADER_BYTES = 2048;
const SIGN_ONS = ['SIGNONMSGSRSV1', 'SIGNONMSGSRS'];
const STATEMENTS = ['STMTRS', 'CCSTMTRS', 'INVSTMTRS'];
const TRANSACTIONS = ['STMTTRN'];

interface OfxTag {
  /** In capitals. */
  name: string;
  closing: boolean;
  /** What stands between this tag and the next. */
  text: string;
}

interface OfxBlock {
  name: string;
  tags: OfxTag[];
}

function ofxEncoding(bytes: Uint8Array): string {
  const hasUtf8Mark = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  if (hasUtf8Mark) return 'utf-8';

  const header = new TextDecoder('windows-1252').decode(bytes.subarray(0, OFX_HEADER_BYTES));
  const encoding = /^\s*ENCODING:(.*)$/im.exec(header)?.[1].trim().toUpperCase();
  const charset = /^\s*CHARSET:(.*)$/im.exec(header)?.[1].trim();
  if (encoding !== 'USASCII' || !charset) return 'utf-8';
  if (charset.includes('1252')) return 'windows-1252';
  return /^iso-/i.test(charset) ? charset : `iso-${charset}`;
}

function readOfx(text: string): Contents {
  const tags = ofxTags(text);
  const start = tags.findIndex((tag) => tag.name === 'OFX' && !tag.closing);
  if (start < 0) return { accounts: [] };

  const { blocks } = cutBlocks(tags.slice(start), [...SIGN_ONS, ...STATEMENTS]);
  const signOns = blocks.filter((block) => SIGN_ONS.includes(block.name));
  const bankFid = firstTexts(signOns.flatMap((block) => block.tags)).get('FID');
  return {
    accounts: blocks.filter((block) => STATEMENTS.includes(block.name)).map((block) => ofxAccount(block, bankFid)),
  };
}

/** Closing tags of values are optional, so tags are only read in a row here, never paired up. */
function ofxTags(text: string): OfxTag[] {
  const pattern = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([a-z][\w.:-]*)(?=[\s/>])[^<>]*>/gi;
  const tags: OfxTag[] = [];
  let end = 0;
  const addText = (piece: string) => {
    const tag = tags[tags.length - 1];
    if (tag) tag.text += piece;
  };
  for (const match of text.matchAll(pattern)) {
    addText(resolveEntities(text.slice(end, match.index)));
    end = match.index + match[0].length;
    const [, cdata, slash, name] = match;
    if (name === undefined) addText(cdata);
    else tags.push({ name: name.toUpperCase(), closing: slash === '/', text: '' });
  }
  addText(resolveEntities(text.slice(end)));

  for (const tag of tags) tag.text = tag.text.replace(/\u00a0/g, ' ').trim();
  return tags;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function resolveEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi, (written, hex, decimal, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : written;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    const isCharacter = code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
    return isCharacter ? String.fromCodePoint(code) : written;
  });
}

/**
 * Cuts out the blocks that start at one of the named tags. A block ends at its own closing tag, at the next block's
 * start or at the end, so one that was never closed can't swallow its neighbour. `rest` is what is in no block.
 */
function cutBlocks(tags: OfxTag[], names: readonly string[]): { blocks: OfxBlock[]; rest: OfxTag[] } {
  const blocks: OfxBlock[] = [];
  const rest: OfxTag[] = [];
  let open: OfxBlock | null = null;
  for (const tag of tags) {
    if (!tag.closing && names.includes(tag.name)) {
      open = { name: tag.name, tags: [] };
      blocks.push(open);
    } else if (tag.closing && tag.name === open?.name) {
      open = null;
    } else {
      (open?.tags ?? rest).push(tag);
    }
  }
  return { blocks, rest };
}

/** The first text that isn't empty, for each tag name. */
function firstTexts(tags: OfxTag[]): Map<string, string> {
  const texts = new Map<string, string>();
  for (const { name, closing, text } of tags) {
    if (!closing && text !== '' && !texts.has(name)) texts.set(name, text);
  }
  return texts;
}

function ofxAccount(statement: OfxBlock, bankFid: string | undefined): RawAccount {
  // The account numbers inside a transaction are the other party's, so only the rest describes this account.
  const { blocks, rest } = cutBlocks(statement.tags, TRANSACTIONS);
  const about = firstTexts(rest);
  return {
    fid: bankFid ?? about.get('BANKID') ?? about.get('BROKERID') ?? null,
    bankAccountId: about.get('ACCTID') ?? null,
    accountType: about.get('ACCTTYPE') ?? null,
    transactions: blocks.map(ofxTransaction).filter((transaction) => transaction !== null),
    orders: [],
  };
}

function ofxTransaction(block: OfxBlock): RawTransaction | null {
  const texts = firstTexts(block.tags);
  const date = parseDate(/^\d{8}/.exec(texts.get('DTPOSTED') ?? '')?.[0] ?? '', 'YMD');
  if (date === null) return null;

  const writtenAmount = texts.get('TRNAMT') ?? '';
  // OFX writes no thousands separators, so a lone one is always the decimal point.
  const amount = parseAmount(writtenAmount, FILE_DIGITS);
  if (Number.isNaN(amount)) throw new ImportProblem(`Could not read the amount ${writtenAmount} in this file.`);

  // Other kinds of transaction put the bank's own reference in REFNUM.
  const mayBeCheck = (texts.get('TRNTYPE') ?? 'CHECK').toUpperCase() === 'CHECK';
  return {
    date,
    amount,
    payee: texts.get('NAME') ?? texts.get('PAYEE') ?? '',
    memo: texts.get('MEMO') ?? null,
    checkNumber: texts.get('CHECKNUM') ?? (mayBeCheck ? texts.get('REFNUM') : undefined) ?? null,
    category: null,
    fitId: texts.get('FITID') ?? null,
    lines: null,
  };
}

// ---- CSV ----

function readCsv(text: string, currencyDigits: number): Contents {
  const [header, ...rows] = textLines(text);
  const separator = csvSeparator(header);
  const columns = csvCells(header, separator).map((name) => name.toLowerCase());
  const has = (name: string) => columns.includes(name);
  if (!has('date') || !(has('amount') || has('outflow') || has('inflow'))) {
    return { accounts: [], problem: NO_COLUMNS };
  }

  const transactions: RawTransaction[] = [];
  for (const row of rows) {
    const cells = csvCells(row, separator);
    const cell = (name: string) => cells[columns.indexOf(name)] ?? '';
    const [date, amount, outflow, inflow] = ['date', 'amount', 'outflow', 'inflow'].map(cell);
    if (date === '' || (amount === '' && outflow === '' && inflow === '')) continue;
    transactions.push({
      date,
      amount: has('amount') ? amountOrZero(amount, currencyDigits) : inflowLessOutflow(inflow, outflow, currencyDigits),
      payee: cell('payee'),
      memo: orNull(cell('memo')),
      checkNumber: orNull(cell('check')),
      category: orNull(cell('category')),
      fitId: null,
      lines: null,
    });
  }
  const account: RawAccount = { fid: null, bankAccountId: null, accountType: null, transactions, orders: [] };
  return transactions.length > 0 ? { accounts: [account] } : { accounts: [], problem: NO_COLUMNS };
}

function csvSeparator(header: string): string {
  // Every second piece between quotes is inside them.
  const unquoted = header
    .split('"')
    .filter((_, i) => i % 2 === 0)
    .join('');
  return [',', ';', '\t'].find((separator) => unquoted.includes(separator)) ?? ',';
}

function csvCells(line: string, separator: string): string[] {
  const cells = [''];
  line.split('"').forEach((piece, i) => {
    const isQuoted = i % 2 === 1;
    const [first, ...others] = isQuoted ? [piece] : piece.split(separator);
    cells[cells.length - 1] += first;
    cells.push(...others);
  });
  return cells.map((cell) => cell.trim());
}

function inflowLessOutflow(inflow: string, outflow: string, currencyDigits: number): number {
  // Subtracted as whole thousandths, so that 0.3 less 0.1 is 0.2 exactly.
  const scale = 10 ** FILE_DIGITS;
  return (
    (Math.round(amountOrZero(inflow, currencyDigits) * scale) -
      Math.round(amountOrZero(outflow, currencyDigits) * scale)) /
    scale
  );
}
