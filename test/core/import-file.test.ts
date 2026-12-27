import { describe, expect, it, test } from 'vitest';
import {
  accountLabel,
  DATE_ORDERS,
  dateOf,
  decodeImportFile,
  defaultOrder,
  importKind,
  ImportProblem,
  parseAmount,
  parseDate,
  type ImportKind,
  type RawTransaction,
  readImportFile,
} from '../../src/engine/core/import-file';

const NOTHING_READ =
  'Nothing in this file could be read. It may be empty or damaged: download it from your bank again.';
const NO_TRANSACTIONS = 'There are no transactions in this file.';
const UNKNOWN_DATES = 'The dates in this file are not in a format Dollar Duty knows.';
const ONLY_INVESTMENTS =
  'This file only has investment records, such as share trades, which a YNAB4 budget can’t hold.';
const NO_COLUMNS =
  'The first line of a CSV file must name its columns: Date, Payee, Category, Memo, Outflow and Inflow.';

const lines = (...all: string[]) => all.join('\n');

function problemOf(text: string, kind: ImportKind): string {
  try {
    readImportFile(text, kind);
  } catch (error) {
    expect(error).toBeInstanceOf(ImportProblem);
    return (error as ImportProblem).message;
  }
  throw new Error('the file was read without a problem');
}

const blank: RawTransaction = {
  date: '',
  amount: 0,
  payee: '',
  memo: null,
  checkNumber: null,
  category: null,
  fitId: null,
  lines: null,
};

describe('importKind', () => {
  test.each([
    ['march.qif', 'qif'],
    ['March.QIF', 'qif'],
    ['a.ofx', 'ofx'],
    ['a.b.Qfx', 'ofx'],
    ['a.csv', 'csv'],
    ['a.csv.txt', null],
    ['csv', null],
    ['', null],
  ])('%s is %s', (name, kind) => expect(importKind(name)).toBe(kind));
});

describe('decodeImportFile', () => {
  const utf8 = (text: string) => new TextEncoder().encode(text);
  const oneByteEach = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
  const header = (encoding: string, charset: string) =>
    `OFXHEADER:100\r\nENCODING:${encoding}\r\nCHARSET:${charset}\r\n\r\n<OFX>`;

  it('reads UTF-8 and drops a byte order mark', () => {
    expect(decodeImportFile(utf8('Café'), 'qif')).toBe('Café');
    expect(decodeImportFile(utf8('\ufeffDate'), 'csv')).toBe('Date');
    expect(decodeImportFile(utf8('\ufeff<OFX>é'), 'ofx')).toBe('<OFX>é');
  });

  it.each(['1252', 'windows-1252', 'CP1252'])('reads charset %s as Windows-1252', (charset) => {
    // 0x80 is the euro sign in Windows-1252 only.
    expect(decodeImportFile(oneByteEach(`${header('USASCII', charset)}\x80\xe9`), 'ofx')).toMatch(/€é$/);
  });

  it.each(['ISO-8859-2', 'iso-8859-2', '8859-2'])('reads charset %s as ISO-8859-2', (charset) => {
    expect(decodeImportFile(oneByteEach(`${header('USASCII', charset)}\xb1`), 'ofx')).toMatch(/ą$/);
  });

  it('takes the header lines in any case', () => {
    const text = 'encoding:usascii\ncharset:1252\n<OFX>\xe9';
    expect(decodeImportFile(oneByteEach(text), 'ofx')).toMatch(/é$/);
  });

  it.each([
    ['UTF-8', '1252'],
    ['USASCII', 'NONE'],
    ['USASCII', ''],
  ])('stays with UTF-8 for encoding %s and charset "%s"', (encoding, charset) => {
    expect(decodeImportFile(utf8(`${header(encoding, charset)}é`), 'ofx')).toMatch(/>é$/);
  });

  it('looks for the header in the first 2,048 bytes of an OFX file only', () => {
    const late = `${' '.repeat(2048)}\n${header('USASCII', '1252')}é`;
    expect(decodeImportFile(utf8(late), 'ofx')).toMatch(/>é$/);
    expect(decodeImportFile(utf8(`${header('USASCII', '1252')}é`), 'csv')).toMatch(/>é$/);
  });
});

describe('parseDate', () => {
  test.each([
    ['31/12/2024', 'DMY', '2024-12-31'],
    ['12/31/2024', 'MDY', '2024-12-31'],
    ['2024-12-31', 'YMD', '2024-12-31'],
    ['3.4.2024', 'DMY', '2024-04-03'],
    ["1/ 5'24", 'MDY', '2024-01-05'],
    ["1/ 5' 4", 'MDY', '2004-01-05'],
    [' 03 / 04 / 2024 ', 'DMY', '2024-04-03'],
    ['3/4/2024 9:05', 'DMY', '2024-04-03'],
    ['3/4/2024 10:30:59 PM', 'DMY', '2024-04-03'],
    ['20240403 10:30', 'YMD', '2024-04-03'],
    ['030424', 'DMY', '2024-04-03'],
    ['040324', 'MDY', '2024-04-03'],
    ['240403', 'YMD', '2024-04-03'],
    ['03042024', 'DMY', '2024-04-03'],
    ['04032024', 'MDY', '2024-04-03'],
    ['20240403', 'YMD', '2024-04-03'],
    ['1/1/70', 'DMY', '2070-01-01'],
    ['1/1/71', 'DMY', '1971-01-01'],
    ['1/1/0', 'DMY', '2000-01-01'],
    ['29/2/2024', 'DMY', '2024-02-29'],
    ['29/2/2000', 'DMY', '2000-02-29'],
    ['1/1/1000', 'DMY', '1000-01-01'],
    ['31/12/3000', 'DMY', '3000-12-31'],
  ] as const)('%s as %s is %s', (raw, order, date) => expect(parseDate(raw, order)).toBe(date));

  test.each([
    ['29/2/2023', 'DMY'],
    ['29/2/1900', 'DMY'],
    ['31/4/2024', 'DMY'],
    ['0/4/2024', 'DMY'],
    ['1/0/2024', 'DMY'],
    ['1/13/2024', 'DMY'],
    ['31/12/2024', 'MDY'],
    ['31/12/2024', 'YMD'],
    ['1/1/999', 'DMY'],
    ['1/1/0024', 'DMY'],
    ['1/1/3001', 'DMY'],
    ['1/1/02024', 'DMY'],
    ['1/1', 'DMY'],
    ['1/1/2024/1', 'DMY'],
    ['1//2024', 'DMY'],
    ['3 Apr 2024', 'DMY'],
    ['3/Apr/2024', 'DMY'],
    ['03 04 2024', 'DMY'],
    ['3/4/2024 noon', 'DMY'],
    ['0304202', 'DMY'],
    ['03042', 'DMY'],
    ['', 'DMY'],
  ] as const)('%s as %s is no date', (raw, order) => expect(parseDate(raw, order)).toBeNull());
});

describe('dateOf and defaultOrder', () => {
  it('reads a QIF or CSV date in the order asked, and returns an OFX date as it is', () => {
    expect(dateOf({ ...blank, date: '3/4/2024' }, 'qif', 'DMY')).toBe('2024-04-03');
    expect(dateOf({ ...blank, date: '3/4/2024' }, 'csv', 'MDY')).toBe('2024-03-04');
    expect(dateOf({ ...blank, date: '30/4/2024' }, 'csv', 'MDY')).toBeNull();
    expect(dateOf({ ...blank, date: '2024-04-03' }, 'ofx', 'DMY')).toBe('2024-04-03');
  });

  it("starts with the budget's order if possible, else the first possible, else the budget's", () => {
    expect(defaultOrder(['DMY', 'MDY'], 'MDY')).toBe('MDY');
    expect(defaultOrder(['DMY', 'MDY'], 'YMD')).toBe('DMY');
    expect(defaultOrder([], 'YMD')).toBe('YMD');
  });
});

describe('parseAmount', () => {
  test.each([
    ['12.34', 2, 12.34],
    ['+12.34', 2, 12.34],
    ['-12.34', 2, -12.34],
    ['-$12.34', 2, -12.34],
    ['$ -12.34', 2, -12.34],
    ['12.34-', 2, -12.34],
    [' 12.34- ', 2, -12.34],
    ['12-34', 2, 1234],
    ['(12.34)', 2, -12.34],
    ['($12.34)', 2, -12.34],
    ['(-12.34)', 2, 12.34],
    ['€ 1 234,50', 2, 1234.5],
    ['1,234.56', 2, 1234.56],
    ['1.234,56', 2, 1234.56],
    ['12,34,567.8', 2, 1234567.8],
    ['1,234,567', 2, 1234567],
    ['1.234.567', 3, 1234567],
    ['1,234,56', 2, 123456],
    ['1,234', 2, 1234],
    ['1.234', 0, 1234],
    ['1.234', 3, 1.234],
    ['1.23', 0, 1],
    ['1.2345', 2, 1.23],
    ['.5', 2, 0.5],
    ['5.', 2, 5],
    ['1.005', 3, 1.005],
    ['1.0050', 2, 1.01],
    ['-1.0050', 2, -1.01],
    ['2.5', 0, 3],
    ['-2.5', 0, -3],
    ['0.99', 0, 1],
    ['0', 2, 0],
    ['-0.00', 2, 0],
    ['(0)', 2, 0],
    ['-0.0010', 2, 0],
  ])('%s to %d places is %d', (raw, digits, amount) => expect(parseAmount(raw, digits)).toBe(amount));

  test.each(['', '-', '()', 'none', '.,'])('"%s" is not a number', (raw) => expect(parseAmount(raw, 2)).toBeNaN());
});

describe('accountLabel', () => {
  test.each([
    ['CHECKING', '000123456789', 'CHECKING: ********6789'],
    ['Bank', '12', 'Bank: ********12'],
    ['Bank', null, 'Bank'],
    [null, '123456', '********3456'],
    [null, null, 'this file'],
  ])('%s and %s is %s', (accountType, bankAccountId, label) =>
    expect(accountLabel({ accountType, bankAccountId })).toBe(label),
  );
});

describe('QIF', () => {
  const read = (...all: string[]) => readImportFile(lines(...all), 'qif');
  const problem = (...all: string[]) => problemOf(lines(...all), 'qif');

  it('reads every field of a transaction', () => {
    const file = read('!Type:Bank', 'D 25/12/2024 ', 'T-1,234.50', 'N101', 'PCorner Shop', 'MMilk', 'LFood', 'CX', '^');
    expect(file).toEqual({
      kind: 'qif',
      emptyAccounts: 0,
      accounts: [
        {
          fid: null,
          bankAccountId: null,
          accountType: 'Bank',
          orders: ['DMY'],
          transactions: [
            {
              date: '25/12/2024',
              amount: -1234.5,
              payee: 'Corner Shop',
              memo: 'Milk',
              checkNumber: '101',
              category: 'Food',
              fitId: null,
              lines: null,
            },
          ],
        },
      ],
    });
  });

  it('gives null for empty text, an empty payee, and 0 for an amount that is no number', () => {
    const [account] = read('!Type:Bank', 'D1/2/2024', 'Tnone', 'N', 'P', 'M ', 'L', '^', 'D1/2/2024', '^').accounts;
    expect(account.transactions).toEqual([
      { ...blank, date: '1/2/2024' },
      { ...blank, date: '1/2/2024' },
    ]);
  });

  it.each(['\r\n', '\r', '\n'])('ends lines with %j and trims them', (end) => {
    const text = ['  !type:bank ', '', ' D1/2/2024', '\tT5 ', ' ^ ', ''].join(end);
    expect(readImportFile(text, 'qif').accounts[0].transactions).toEqual([{ ...blank, date: '1/2/2024', amount: 5 }]);
  });

  it.each([
    ['Bank', 'Bank'],
    ['CC', 'Credit Card'],
    ['ccard', 'Credit Card'],
    ['CASH', 'Cash'],
    ['Oth A', 'Other Assets'],
    ['oth l', 'Other Liabilities'],
  ])('reads type %s as %s', (type, accountType) => {
    expect(read(`!TYPE:${type}`, 'D1/2/2024', '^').accounts[0].accountType).toBe(accountType);
  });

  it('is a Bank file when it has no type line', () => {
    const [account] = read('D1/2/2024', 'T5', '^').accounts;
    expect(account).toMatchObject({ accountType: 'Bank', transactions: [{ amount: 5 }] });
  });

  it('reads split lines, which may begin with any of their three parts', () => {
    const [account] = read(
      '!Type:Bank',
      'D1/2/2024',
      'T-10',
      'LFood',
      'SFood',
      'EBread',
      '$-4',
      '$-1',
      'EFor the cat',
      'SPets',
      '$-5',
      'LIgnored',
      '^',
    ).accounts;
    expect(account.transactions).toEqual([
      {
        ...blank,
        date: '1/2/2024',
        amount: -10,
        category: 'Food',
        lines: [
          { category: 'Food', memo: 'Bread', amount: -4 },
          { category: null, memo: null, amount: -1 },
          { category: 'Pets', memo: 'For the cat', amount: -5 },
        ],
      },
    ]);
  });

  it('keeps a split line that has no amount, as 0', () => {
    const [account] = read('D1/2/2024', 'SFood', '^').accounts;
    expect(account.transactions[0].lines).toEqual([{ category: 'Food', memo: null, amount: 0 }]);
  });

  it('drops a transaction with no date and one with no end', () => {
    const [account] = read('!Type:Bank', 'T1', '^', 'D1/2/2024', 'T2', '^', 'D1/2/2024', 'T3').accounts;
    expect(account.transactions.map((t) => t.amount)).toEqual([2]);
  });

  it('does not carry an unfinished transaction into the next account', () => {
    const { accounts } = read('!Type:Bank', 'D1/2/2024', '^', 'D1/2/2024', 'PCut off', '!Type:Cash', 'D1/2/2024', '^');
    expect(accounts.map((a) => a.transactions)).toEqual([
      [{ ...blank, date: '1/2/2024' }],
      [{ ...blank, date: '1/2/2024' }],
    ]);
  });

  it('gives an account the number described before it, and only that one', () => {
    const { accounts } = read(
      '!Account',
      'NEveryday 1234',
      'TBank',
      'D9/9/9999',
      '^',
      '!Type:Bank',
      'D1/2/2024',
      'N7',
      '^',
      '!Type:Cash',
      'D1/2/2024',
      '^',
    );
    expect(accounts.map((a) => a.bankAccountId)).toEqual(['Everyday 1234', null]);
    expect(accounts[0].transactions).toEqual([{ ...blank, date: '1/2/2024', checkNumber: '7' }]);
  });

  it('goes on with the account after another ! line ends a description', () => {
    const { accounts } = read(
      '!Type:Bank',
      'D1/2/2024',
      '^',
      '!Account',
      'NOther',
      '^',
      '!Clear:AutoSwitch',
      'D2/2/2024',
      '^',
    );
    expect(accounts).toHaveLength(1);
    expect(accounts[0].transactions.map((t) => t.date)).toEqual(['1/2/2024', '2/2/2024']);
  });

  it('leaves out and counts the accounts with no transactions', () => {
    const file = read('!Type:Bank', '!Type:Cash', 'D1/2/2024', '^', '!Type:CCard', 'T5', '^');
    expect(file.accounts.map((a) => a.accountType)).toEqual(['Cash']);
    expect(file.emptyAccounts).toBe(2);
  });

  it('skips an unknown type until the next known one, and drops the account just before it', () => {
    const { accounts, emptyAccounts } = read(
      '!Type:Cash',
      'D1/2/2024',
      '^',
      '!Type:Bank',
      'D1/2/2024',
      '^',
      '!Type:Invst',
      'Dnot a date',
      'NBuy',
      '^',
      '!Type:CCard',
      'D1/2/2024',
      '^',
    );
    expect(accounts.map((a) => a.accountType)).toEqual(['Cash', 'Credit Card']);
    expect(emptyAccounts).toBe(0);
  });

  it('does not give an unknown type’s number to the account after it', () => {
    const { accounts } = read('!Account', 'NShares', '^', '!Type:Invst', '^', '!Type:Bank', 'D1/2/2024', '^');
    expect(accounts[0].bankAccountId).toBeNull();
  });

  it('says so when it has investments only, or nothing', () => {
    expect(problem('!Type:Invst', 'D1/2/2024', '^')).toBe(ONLY_INVESTMENTS);
    expect(problem('!Type:Bank', 'D1/2/2024', '^', '!Type:Invst', '^')).toBe(ONLY_INVESTMENTS);
    expect(problem('!Type:Invst', '^', '!Type:Bank')).toBe(NO_TRANSACTIONS);
    expect(problem('!Type:Bank')).toBe(NO_TRANSACTIONS);
    expect(problem('')).toBe(NO_TRANSACTIONS);
  });

  it('lists the orders in which every date of every account is a real day', () => {
    const orders = (...dates: string[]) =>
      read(...dates.flatMap((date) => ['!Type:Bank', `D${date}`, '^'])).accounts.map((a) => a.orders);
    expect(DATE_ORDERS).toEqual(['DMY', 'MDY', 'YMD']);
    expect(orders('1/2/3')).toEqual([['DMY', 'MDY', 'YMD']]);
    expect(orders('1/2/2024', '13/2/2024')).toEqual([['DMY'], ['DMY']]);
    expect(problem('D13/2/2024', '^', 'D2/13/2024', '^')).toBe(UNKNOWN_DATES);
    expect(problem('D3 April', '^')).toBe(UNKNOWN_DATES);
  });
});

describe('OFX', () => {
  const read = (...all: string[]) => readImportFile(lines(...all), 'ofx');
  const inStatement = (...all: string[]) => read('<OFX><STMTRS>', ...all, '</STMTRS></OFX>').accounts[0].transactions;
  const inTransaction = (...all: string[]) =>
    inStatement('<STMTTRN><DTPOSTED>20240403<TRNAMT>5', ...all, '</STMTTRN>')[0];
  const row = (id: string) => `<STMTTRN><DTPOSTED>20240403<TRNAMT>1<FITID>${id}</STMTTRN>`;
  const found: RawTransaction = { ...blank, date: '2024-04-03', amount: 5 };

  const sgml = lines(
    'OFXHEADER:100',
    'DATA:OFXSGML',
    '',
    '<OFX>',
    '<SIGNONMSGSRSV1><SONRS><FI><ORG>Test Bank<FID>',
    '<FID>777</FI></SONRS></SIGNONMSGSRSV1>',
    '<BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>USD',
    '<BANKACCTFROM><BANKID>999<ACCTID>000123456<ACCTTYPE>CHECKING</BANKACCTFROM>',
    '<BANKTRANLIST>',
    '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20240403120000[-5:EST]<TRNAMT>-12.34<FITID>f1<NAME>Shop &amp; Co<MEMO>Milk</STMTTRN>',
    '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
  );
  const expected = {
    kind: 'ofx',
    emptyAccounts: 0,
    accounts: [
      {
        fid: '777',
        bankAccountId: '000123456',
        accountType: 'CHECKING',
        orders: [],
        transactions: [{ ...blank, date: '2024-04-03', amount: -12.34, payee: 'Shop & Co', memo: 'Milk', fitId: 'f1' }],
      },
    ],
  };

  it('reads SGML, where values have no closing tags', () => {
    expect(readImportFile(sgml, 'ofx')).toEqual(expected);
  });

  it('reads XML alike, and tag names in any case', () => {
    const xml = sgml
      .replace(/^[\s\S]*?<OFX>/, '<?xml version="1.0"?><?OFX OFXHEADER="200"?><OFX>')
      .replace(/<([A-Z]+)>([^<\n]+)/g, '<$1>\n  $2  \n</$1>');
    expect(xml).toContain('</TRNAMT>');
    expect(readImportFile(xml, 'ofx')).toEqual(expected);
    expect(
      readImportFile(
        xml.replace(/<\/?\w+>/g, (tag) => tag.toLowerCase()),
        'ofx',
      ),
    ).toEqual(expected);
  });

  it('resolves entities once, and leaves unknown ones', () => {
    const name = '&lt;A&gt; &quot;B&apos; &#67;&#x44;&nbsp;E &amp;lt; &euro; &#0; AT&T';
    expect(inTransaction(`<NAME>${name}`).payee).toBe(`<A> "B' CD E &lt; &euro; &#0; AT&T`);
    expect(inTransaction('<NAME>&nbsp;A\u00a0B&#160;').payee).toBe('A B');
  });

  it('takes CDATA as plain text, and a < that starts no tag as text', () => {
    expect(inTransaction('<NAME><![CDATA[A <B> &amp; C]]></NAME>').payee).toBe('A <B> &amp; C');
    expect(inTransaction('<NAME>2 < 3 <3</NAME>').payee).toBe('2 < 3 <3');
  });

  it('has no accounts without an OFX tag, or without statements', () => {
    expect(problemOf(`<STMTRS>${row('a')}</STMTRS>`, 'ofx')).toBe(NOTHING_READ);
    expect(problemOf('', 'ofx')).toBe(NOTHING_READ);
    expect(problemOf('<OFX></OFX>', 'ofx')).toBe(NOTHING_READ);
    expect(problemOf('<OFX><STMTRS></STMTRS></OFX>', 'ofx')).toBe(NO_TRANSACTIONS);
  });

  it('reads bank, card and investment statements, closed or not', () => {
    const file = read(
      '<OFX>',
      `<STMTRS><BANKID>1<ACCTID>A${row('a')}`,
      `<CCSTMTRS><ACCTID>B${row('b')}</CCSTMTRS>`,
      row('outside'),
      `<INVSTMTRS><BROKERID>broker<ACCTID>C${row('c')}`,
      '<BUYSTOCK><INVTRAN><FITID>trade<DTTRADE>20240403</INVTRAN><TOTAL>-5</BUYSTOCK></INVSTMTRS>',
      '<STMTRS><ACCTID>Empty',
    );
    expect(file.accounts.map((a) => [a.fid, a.bankAccountId, a.transactions.map((t) => t.fitId)])).toEqual([
      ['1', 'A', ['a']],
      [null, 'B', ['b']],
      ['broker', 'C', ['c']],
    ]);
    expect(file.emptyAccounts).toBe(1);
  });

  it('takes the bank from the sign-on for every account, when it has one', () => {
    const accounts = (signOn: string) =>
      read('<OFX>', signOn, `<STMTRS><BANKID>1${row('a')}</STMTRS><STMTRS><BANKID>2${row('b')}</STMTRS>`).accounts;
    expect(accounts('<SIGNONMSGSRS><FID>9</SIGNONMSGSRS>').map((a) => a.fid)).toEqual(['9', '9']);
    expect(accounts('<SIGNONMSGSRSV1><FID></SIGNONMSGSRSV1>').map((a) => a.fid)).toEqual(['1', '2']);
    expect(accounts('<FID>9').map((a) => a.fid)).toEqual(['1', '2']);
  });

  it("does not take the other party's account in a transaction for this one", () => {
    const [account] = read(
      '<OFX><STMTRS>',
      '<STMTTRN><DTPOSTED>20240403<TRNAMT>5<BANKACCTTO><BANKID>8<ACCTID>other<ACCTTYPE>SAVINGS</BANKACCTTO></STMTTRN>',
      '<BANKACCTFROM><BANKID>1<ACCTID>mine<ACCTTYPE>CHECKING</BANKACCTFROM></STMTRS>',
    ).accounts;
    expect(account).toMatchObject({ fid: '1', bankAccountId: 'mine', accountType: 'CHECKING' });
  });

  it('ends a transaction at the next one, too', () => {
    const open = '<STMTTRN><DTPOSTED>20240403<TRNAMT>';
    expect(inStatement(`${open}1<MEMO>one`, `${open}2`).map((t) => [t.amount, t.memo])).toEqual([
      [1, 'one'],
      [2, null],
    ]);
  });

  it('takes the payee from NAME or PAYEE', () => {
    expect(inTransaction('<NAME>Shop')).toEqual({ ...found, payee: 'Shop' });
    expect(inTransaction('<PAYEE>Shop').payee).toBe('Shop');
    expect(inTransaction('<PAYEE><NAME>Shop<CITY>Town</PAYEE>').payee).toBe('Shop');
    expect(inTransaction()).toEqual(found);
  });

  it.each([
    ['<CHECKNUM>12<REFNUM>99', '12'],
    ['<TRNTYPE>CHECK<REFNUM>99', '99'],
    ['<TRNTYPE>check<REFNUM>99', '99'],
    ['<REFNUM>99', '99'],
    ['<TRNTYPE>DEBIT<REFNUM>99', null],
    ['<TRNTYPE>DEBIT<CHECKNUM>12', '12'],
  ])('finds the check number in %s', (tags, checkNumber) => {
    expect(inTransaction(tags).checkNumber).toBe(checkNumber);
  });

  it('drops a transaction whose date is missing or no real day', () => {
    const on = (date: string) => `<STMTTRN><DTPOSTED>${date}<TRNAMT>1</STMTTRN>`;
    const dates = inStatement(on('20240229'), on('20230229'), on('2024'), on(''), '<STMTTRN><TRNAMT>1</STMTTRN>');
    expect(dates.map((t) => t.date)).toEqual(['2024-02-29']);
  });

  it('refuses an amount that is no number', () => {
    const amount = (written: string) =>
      problemOf(`<OFX><STMTRS><STMTTRN><DTPOSTED>20240403<TRNAMT>${written}</STMTTRN></STMTRS></OFX>`, 'ofx');
    expect(amount('n/a')).toBe('Could not read the amount n/a in this file.');
    expect(amount('')).toBe('Could not read the amount  in this file.');
  });
});

describe('CSV', () => {
  const read = (...all: string[]) => readImportFile(lines(...all), 'csv');
  const transactions = (...all: string[]) => read(...all).accounts[0].transactions;

  it('finds its columns by name, in any case and order', () => {
    expect(
      read(' inflow,OUTFLOW,Balance,Memo,Category,"Payee",date,Check', '0.3,0.1,9,Milk,Food,Shop,1/2/2024,7'),
    ).toEqual({
      kind: 'csv',
      emptyAccounts: 0,
      accounts: [
        {
          fid: null,
          bankAccountId: null,
          accountType: null,
          orders: ['DMY', 'MDY'],
          transactions: [
            {
              date: '1/2/2024',
              amount: 0.2,
              payee: 'Shop',
              memo: 'Milk',
              checkNumber: '7',
              category: 'Food',
              fitId: null,
              lines: null,
            },
          ],
        },
      ],
    });
  });

  it('uses the Amount column when there is one, else inflow less outflow', () => {
    expect(transactions('Date,Amount,Inflow', '1/2/2024,-5,9')[0].amount).toBe(-5);
    expect(transactions('Date,Outflow', '1/2/2024,5')[0].amount).toBe(-5);
    expect(transactions('Date,Inflow', '1/2/2024,5')[0].amount).toBe(5);
    expect(transactions('Date,Inflow', '1/2/2024,none')[0].amount).toBe(0);
  });

  it.each([
    [',', 'Date,Payee,Amount', '1/2/2024,"A, B; C",5', 'A, B; C'],
    [';', 'Date;Payee;Amount', '1/2/2024;A, B;5', 'A, B'],
    [';', '"Paid, or due";Date;Payee;Amount', 'x;1/2/2024;A;5', 'A'],
    ['\t', 'Date\tPayee\tAmount', '1/2/2024\tA, B; C\t5', 'A, B; C'],
  ])('separates with %j', (_, header, row, payee) => {
    expect(transactions(header, row)).toEqual([{ ...blank, date: '1/2/2024', amount: 5, payee }]);
  });

  it('drops quotes and trims values', () => {
    expect(transactions('Date,Payee,Amount', '"1/2/2024", " The ""Old"" Shop " ,"1,234.50"')).toEqual([
      { ...blank, date: '1/2/2024', payee: 'The Old Shop', amount: 1234.5 },
    ]);
  });

  it('skips blank lines and lines with no date or no amount', () => {
    const rows = ['', '  ', ',Shop,5', '1/2/2024,Shop,', '1/2/2024', '1/2/2024,Shop,0'];
    expect(transactions('Date,Payee,Amount', ...rows)).toEqual([{ ...blank, date: '1/2/2024', payee: 'Shop' }]);
  });

  it('asks for the column names when they are missing or nothing is found', () => {
    for (const text of ['', 'Date,Payee', 'Payee,Amount', 'Date,Amount', 'Date,Amount\n,5', '1/2/2024,Shop,5']) {
      expect(problemOf(text, 'csv')).toBe(NO_COLUMNS);
    }
  });

  it('refuses dates that fit no order', () => {
    expect(problemOf('Date,Amount\n1/2/2024,5\nTotal,5', 'csv')).toBe(UNKNOWN_DATES);
  });
});
