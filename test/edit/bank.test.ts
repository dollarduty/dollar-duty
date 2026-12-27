// Import from Bank (docs/bank-import.md): SimpleFIN's token and answers read, its transactions mapped to a file
// account for Import Transactions, and what this device keeps (the access URL, the links), never sent in a URL.
import { describe, expect, it } from 'vitest';
import { memoryKeyValue } from '../../src/engine/kv';
import {
  type BankAccount,
  bankFileAccount,
  BankProblem,
  claim,
  connected,
  disconnected,
  fetchAccounts,
  linkAccount,
  linksOf,
  noteBankImport,
  pullForImport,
  readBank,
  rememberedAccount,
  writeBank,
} from '../../src/engine/edit';
import { accessParts, claimUrl, pull, pullStart, readAccountSet } from '../../src/engine/edit/bank';

const ACCESS = 'https://user123:secret456@bridge.example.org/simplefin';
const token = (url: string) => btoa(url);
const at = (day: string, hour = 12) => Date.parse(`${day}T${String(hour).padStart(2, '0')}:00:00Z`) / 1000;

type Call = { url: string; init: RequestInit };
function fakeFetch(answer: (call: Call) => { status: number; body: string }) {
  const calls: Call[] = [];
  const fn = async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const { status, body } = answer({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => body };
  };
  return { fn, calls };
}

const checking = (transactions: BankAccount['transactions']): BankAccount => ({
  id: 'ACT-1',
  name: 'Checking',
  org: 'Example Bank',
  currency: 'USD',
  transactions,
});

describe('the setup token and access URL', () => {
  it('reads the claim URL a token holds, and refuses anything else', () => {
    expect(claimUrl(token('https://bridge.example.org/simplefin/claim/abc'))).toBe(
      'https://bridge.example.org/simplefin/claim/abc',
    );
    expect(claimUrl(` ${token('https://bridge.example.org/simplefin/claim/abc')}\n`)).toBe(
      'https://bridge.example.org/simplefin/claim/abc',
    );
    expect(() => claimUrl('not base64 at all!')).toThrow(BankProblem);
    expect(() => claimUrl(token('http://bridge.example.org/claim/abc'))).toThrow(BankProblem);
    expect(() => claimUrl(token('just words'))).toThrow(BankProblem);
  });

  it('splits the access URL: no credentials left in it, they go in the Authorization header', () => {
    const { base, authorization } = accessParts(ACCESS);
    expect(base).toBe('https://bridge.example.org/simplefin');
    expect(base).not.toContain('secret456');
    expect(authorization).toBe(`Basic ${btoa('user123:secret456')}`);
    expect(() => accessParts('https://bridge.example.org/simplefin')).toThrow(BankProblem);
    expect(() => accessParts('http://u:p@bridge.example.org/simplefin')).toThrow(BankProblem);
  });

  it('claims with a POST that sends nothing of the person, and warns when the token was used already', async () => {
    const ok = fakeFetch(() => ({ status: 200, body: `${ACCESS}\n` }));
    expect(await claim(token('https://bridge.example.org/simplefin/claim/abc'), ok.fn)).toBe(ACCESS);
    expect(ok.calls[0].url).toBe('https://bridge.example.org/simplefin/claim/abc');
    expect(ok.calls[0].init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
    const used = fakeFetch(() => ({ status: 403, body: 'Forbidden' }));
    await expect(claim(token('https://bridge.example.org/simplefin/claim/abc'), used.fn)).rejects.toThrow(
      /already used/,
    );
    const junk = fakeFetch(() => ({ status: 200, body: '<html>' }));
    await expect(claim(token('https://bridge.example.org/simplefin/claim/abc'), junk.fn)).rejects.toThrow(BankProblem);
  });
});

describe("SimpleFIN's answer", () => {
  it('asks /accounts with the credentials in a header only, for the linked accounts since the start', async () => {
    const f = fakeFetch(() => ({ status: 200, body: JSON.stringify({ errors: [], accounts: [] }) }));
    await fetchAccounts(ACCESS, { startDate: 1_790_000_000.7, accountIds: ['A 1', 'B'] }, f.fn);
    const { url, init } = f.calls[0];
    expect(url).toBe('https://bridge.example.org/simplefin/accounts?start-date=1790000000&account=A+1&account=B');
    expect(url).not.toMatch(/user123|secret456/);
    expect(init.headers).toEqual({ Authorization: `Basic ${btoa('user123:secret456')}`, Accept: 'application/json' });
    expect(init).toMatchObject({ credentials: 'omit', cache: 'no-store' });
  });

  it('turns refusals into words', async () => {
    await expect(fetchAccounts(ACCESS, {}, fakeFetch(() => ({ status: 403, body: '' })).fn)).rejects.toThrow(/refused/);
    await expect(fetchAccounts(ACCESS, {}, fakeFetch(() => ({ status: 402, body: '' })).fn)).rejects.toThrow(
      /subscription/,
    );
    await expect(fetchAccounts(ACCESS, {}, fakeFetch(() => ({ status: 200, body: 'nope' })).fn)).rejects.toThrow(
      BankProblem,
    );
  });

  it('reads protocol 1 (org) and 2 (connections, errlist), leaving out what it cannot read', () => {
    const v1 = readAccountSet({
      errors: ['Connection to Example Bank may need attention'],
      accounts: [
        {
          org: { domain: 'example.com', name: 'Example Bank' },
          id: 'A',
          name: 'Checking',
          currency: 'USD',
          balance: '10.00',
          transactions: [
            { id: 't1', posted: 1790000000, amount: '-4.50', description: 'COFFEE', payee: 'Cafe', memo: '' },
            { id: 't2', posted: 'x', amount: '1' },
          ],
        },
      ],
    });
    expect(v1.errors).toEqual(['Connection to Example Bank may need attention']);
    expect(v1.accounts).toEqual([
      {
        id: 'A',
        name: 'Checking',
        org: 'Example Bank',
        currency: 'USD',
        transactions: [
          {
            id: 't1',
            posted: 1790000000,
            amount: '-4.50',
            description: 'COFFEE',
            payee: 'Cafe',
            memo: null,
            pending: false,
          },
        ],
      },
    ]);
    const v2 = readAccountSet({
      errlist: [{ code: 'con.auth', msg: 'Sign in to your bank again' }],
      connections: [{ conn_id: 'C1', name: 'Credit Union', org_id: 'o', sfin_url: 'https://x' }],
      accounts: [{ id: 'B', name: 'Card', conn_id: 'C1', currency: 'CAD', balance: '0', 'balance-date': 1 }],
    });
    expect(v2.errors).toEqual(['Sign in to your bank again']);
    expect(v2.accounts[0]).toMatchObject({ id: 'B', org: 'Credit Union', currency: 'CAD', transactions: [] });
    expect(() => readAccountSet(null)).toThrow(BankProblem);
  });
});

describe('mapping to a file account', () => {
  it('posted transactions only, as UTC days, in day then id order, the bank id as the FITID', () => {
    const f = bankFileAccount(
      checking([
        {
          id: 'b',
          posted: at('2026-10-08', 23),
          amount: '-42.10',
          description: 'CORNER SHOP #12',
          payee: 'Corner Shop',
        },
        {
          id: 'a',
          posted: at('2026-10-08', 1),
          amount: '-42.10',
          description: 'CORNER SHOP #12',
          payee: 'Corner Shop',
          memo: 'milk',
        },
        { id: 'p', posted: 0, amount: '-9.99', description: 'PENDING THING', pending: true },
        { id: 'q', posted: at('2026-10-09'), amount: '-1.00', description: 'STILL PENDING', pending: true },
        { id: 'z', posted: at('2026-10-07'), amount: '2500', description: 'PAYROLL ACME' },
      ]),
    );
    expect(f).toMatchObject({ fileName: 'SimpleFIN', kind: 'ofx', label: 'Example Bank · Checking' });
    expect(f.account).toMatchObject({ fid: 'SimpleFIN', bankAccountId: 'ACT-1', orders: [], fromBank: true });
    expect(f.account.transactions).toEqual([
      {
        date: '2026-10-07',
        amount: 2500,
        payee: 'PAYROLL ACME',
        memo: null,
        checkNumber: null,
        category: null,
        fitId: 'SimpleFIN:z',
        lines: null,
      },
      {
        date: '2026-10-08',
        amount: -42.1,
        payee: 'Corner Shop',
        memo: 'milk',
        checkNumber: null,
        category: null,
        fitId: 'SimpleFIN:a',
        lines: null,
      },
      {
        date: '2026-10-08',
        amount: -42.1,
        payee: 'Corner Shop',
        memo: 'CORNER SHOP #12',
        checkNumber: null,
        category: null,
        fitId: 'SimpleFIN:b',
        lines: null,
      },
    ]);
  });

  it('reads the same day on every device, whatever its time zone', () => {
    // 23:30 UTC on the 8th is the 9th in Asia and still the 8th in America; the day is always UTC's.
    const f = bankFileAccount(
      checking([{ id: 'x', posted: Date.parse('2026-10-08T23:30:00Z') / 1000, amount: '-1', description: 'X' }]),
    );
    expect(f.account.transactions[0].date).toBe('2026-10-08');
  });
});

describe('what this device keeps', () => {
  const accounts = [
    { id: 'A', name: 'Checking', org: 'Bank', currency: 'USD' },
    { id: 'B', name: 'Card', org: 'Bank', currency: 'USD' },
  ];

  it('links one to one, per budget', () => {
    let s = connected(disconnected(), ACCESS, accounts);
    s = linkAccount(s, '/Budget', 'ACC1', 'A');
    s = linkAccount(s, '/Budget', 'ACC2', 'B');
    s = linkAccount(s, '/Other', 'X', 'A');
    expect(linksOf(s, '/Budget')).toEqual({ ACC1: 'A', ACC2: 'B' });
    // Linking A to ACC2 unlinks it from ACC1, and ACC2's old link goes.
    s = linkAccount(s, '/Budget', 'ACC2', 'A');
    expect(linksOf(s, '/Budget')).toEqual({ ACC2: 'A' });
    s = linkAccount(s, '/Budget', 'ACC2', null);
    expect(linksOf(s, '/Budget')).toEqual({});
    expect(linksOf(s, '/Other')).toEqual({ X: 'A' });
  });

  it('drops links to bank accounts SimpleFIN no longer lists', () => {
    let s = linkAccount(
      linkAccount(connected(disconnected(), ACCESS, accounts), '/Budget', 'ACC1', 'A'),
      '/Budget',
      'ACC2',
      'B',
    );
    s = connected(s, ACCESS, [accounts[0]]);
    expect(linksOf(s, '/Budget')).toEqual({ ACC1: 'A' });
  });

  it('keeps it in the device storage, and forgets it all on disconnect', () => {
    const kv = memoryKeyValue();
    expect(readBank(kv)).toEqual(disconnected());
    const s = linkAccount(connected(disconnected(), ACCESS, accounts), '/Budget', 'ACC1', 'A');
    expect(writeBank(kv, s)).toBe(true);
    expect(readBank(kv)).toEqual(s);
    writeBank(kv, disconnected());
    expect(kv.getItem('dd.bankImport')).toBe(null);
    kv.setItem('dd.bankImport', '{not json');
    expect(readBank(kv)).toEqual(disconnected());
  });

  it('starts a pull 30 days back, then a week before the last import, never past 90 days', () => {
    const now = at('2026-11-27', 15);
    expect(pullStart(null, now)).toBe(at('2026-10-28', 0));
    expect(pullStart(at('2026-11-20', 9), now)).toBe(at('2026-11-13', 0));
    expect(pullStart(at('2026-01-01'), now)).toBe(at('2026-08-30', 0));
  });
});

describe('a pull', () => {
  const answer = (accounts: unknown[], errors: string[] = []) =>
    fakeFetch(() => ({ status: 200, body: JSON.stringify({ errors, accounts }) }));
  const tx = { id: 't1', posted: at('2026-11-20'), amount: '-12.00', description: 'Lunch' };

  it('pulls the linked accounts in one request, the one asked for first, and has each start in its linked account', async () => {
    const kv = memoryKeyValue();
    let s = connected(disconnected(), ACCESS, [
      { id: 'A', name: 'Checking', org: 'Bank', currency: 'USD' },
      { id: 'B', name: 'Card', org: 'Bank', currency: 'USD' },
    ]);
    s = linkAccount(linkAccount(s, '/Budget', 'ACC1', 'A'), '/Budget', 'ACC2', 'B');
    writeBank(kv, s);
    const f = answer([
      { id: 'A', name: 'Checking', currency: 'USD', transactions: [tx] },
      { id: 'B', name: 'Card', currency: 'USD', transactions: [{ ...tx, id: 't2' }] },
    ]);
    const got = await pullForImport(kv, '/Budget', 'USD', f.fn, 'ACC2', at('2026-11-27'));
    expect(f.calls).toHaveLength(1);
    expect(got.files.map((x) => x.account.bankAccountId)).toEqual(['B', 'A']);
    expect(got.problems).toEqual([]);
    expect(rememberedAccount(kv, '/Budget', got.files[0].account, ['ACC1', 'ACC2'])).toBe('ACC2');
    expect(rememberedAccount(kv, '/Budget', got.files[1].account, ['ACC1', 'ACC2'])).toBe('ACC1');
    // Once imported, the next pull starts a week before.
    noteBankImport(kv, '/Budget', got.files[0], at('2026-11-27'));
    await pullForImport(kv, '/Budget', 'USD', f.fn, undefined, at('2026-11-28'));
    expect(f.calls[1].url).toContain(`start-date=${at('2026-10-29', 0)}`);
  });

  it('leaves out an account in another currency, one SimpleFIN did not send, and one with nothing posted', async () => {
    let s = connected(disconnected(), ACCESS, [
      { id: 'A', name: 'Checking', org: 'Bank', currency: 'USD' },
      { id: 'E', name: 'Euro', org: 'Bank', currency: 'EUR' },
      { id: 'G', name: 'Gone', org: 'Bank', currency: 'USD' },
      { id: 'Q', name: 'Quiet', org: 'Bank', currency: 'USD' },
    ]);
    for (const [acc, bank] of [
      ['1', 'A'],
      ['2', 'E'],
      ['3', 'G'],
      ['4', 'Q'],
    ])
      s = linkAccount(s, '/B', acc, bank);
    const f = answer(
      [
        { id: 'A', name: 'Checking', org: { name: 'Bank' }, currency: 'USD', transactions: [tx] },
        { id: 'E', name: 'Euro', org: { name: 'Bank' }, currency: 'EUR', transactions: [tx] },
        {
          id: 'Q',
          name: 'Quiet',
          org: { name: 'Bank' },
          currency: 'USD',
          transactions: [{ ...tx, pending: true, posted: 0 }],
        },
      ],
      ['Bank needs attention'],
    );
    const got = await pull(s, '/B', 'USD', at('2026-11-27'), f.fn);
    expect(got.files.map((x) => x.account.bankAccountId)).toEqual(['A']);
    expect(got.problems).toEqual([
      'SimpleFIN: Bank needs attention',
      'Bank · Euro: this account is in EUR and the budget is in USD, so it was left out.',
      'Bank · Gone: SimpleFIN didn’t send this account. Check it at SimpleFIN Bridge.',
      'Bank · Quiet: no posted transactions since 2026-10-28.',
    ]);
  });

  it('refuses to pull with nothing connected or linked, asking nothing of SimpleFIN', async () => {
    const f = answer([]);
    await expect(pull(disconnected(), '/B', 'USD', 0, f.fn)).rejects.toThrow(BankProblem);
    await expect(pull(connected(disconnected(), ACCESS, []), '/B', 'USD', 0, f.fn)).rejects.toThrow(BankProblem);
    expect(f.calls).toHaveLength(0);
  });
});
