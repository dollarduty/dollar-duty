// Import from Bank (docs/bank-import.md): SimpleFIN's token and answers read, its transactions mapped to a file
// account for Import Transactions, and what this device keeps (the access URL, the links), never sent in a URL.
import { describe, expect, it } from 'vitest';
import { BANK_WORDS, BankProblem, createBankImport } from '../../src/engine/bank';
import { bankFileAccount } from '../../src/engine/bank/file-account';
import { type BankAccount, claim, fetchAccounts } from '../../src/engine/bank/simplefin';
import { rememberedAccount } from '../../src/engine/edit';
import { type KeyValue, memoryKeyValue } from '../../src/engine/kv';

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

const CLAIM = 'https://bridge.example.org/simplefin/claim/abc';
type Listed = { id: string; name: string; org?: { name: string }; currency: string; transactions?: unknown[] };
/** SimpleFIN as it answers a claim, then each request for the accounts with what `listed` holds by then. */
function simplefin(listed: Listed[], errors: string[] = []) {
  return fakeFetch(({ init }) => ({
    status: 200,
    body: init.method === 'POST' ? ACCESS : JSON.stringify({ errors, accounts: listed }),
  }));
}
/** Bank Import on a device that keeps `store`, at the time `clock.now` (Unix seconds). */
const device = (store: KeyValue | null, f: ReturnType<typeof fakeFetch>, clock = { now: at('2026-11-27') }) =>
  createBankImport({ store, fetch: f.fn, clock: () => clock.now * 1000 });
const kept = (store: KeyValue) => JSON.parse(store.getItem('dd.bankImport') ?? 'null');
const US = { locale: 'en_US' };

const checking = (transactions: BankAccount['transactions']): BankAccount => ({
  id: 'ACT-1',
  name: 'Checking',
  org: 'Example Bank',
  currency: 'USD',
  transactions,
});

describe('the setup token and access URL', () => {
  it('reads the claim URL a token holds, and refuses anything else', async () => {
    const f = fakeFetch(() => ({ status: 200, body: ACCESS }));
    await claim(token(CLAIM), f.fn);
    await claim(` ${token(CLAIM)}\n`, f.fn);
    expect(f.calls.map((c) => c.url)).toEqual([CLAIM, CLAIM]);
    for (const bad of ['not base64 at all!', token('http://bridge.example.org/claim/abc'), token('just words')])
      await expect(claim(bad, f.fn)).rejects.toThrow(BankProblem);
    expect(f.calls).toHaveLength(2);
  });

  it('splits the access URL: no credentials left in it, they go in the Authorization header', async () => {
    const f = fakeFetch(() => ({ status: 200, body: '{}' }));
    await fetchAccounts(ACCESS, {}, f.fn);
    expect(f.calls[0].url).toBe('https://bridge.example.org/simplefin/accounts');
    expect(f.calls[0].url).not.toContain('secret456');
    expect(f.calls[0].init.headers).toMatchObject({ Authorization: `Basic ${btoa('user123:secret456')}` });
    for (const bad of ['https://bridge.example.org/simplefin', 'http://u:p@bridge.example.org/simplefin'])
      await expect(fetchAccounts(bad, {}, f.fn)).rejects.toThrow(BankProblem);
    expect(f.calls).toHaveLength(1);
  });

  it('claims with a POST that sends nothing of the person, and warns when the token was used already', async () => {
    const ok = fakeFetch(() => ({ status: 200, body: `${ACCESS}\n` }));
    expect(await claim(token(CLAIM), ok.fn)).toBe(ACCESS);
    expect(ok.calls[0].url).toBe(CLAIM);
    expect(ok.calls[0].init).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
    const used = fakeFetch(() => ({ status: 403, body: 'Forbidden' }));
    await expect(claim(token(CLAIM), used.fn)).rejects.toThrow(/already used/);
    const junk = fakeFetch(() => ({ status: 200, body: '<html>' }));
    await expect(claim(token(CLAIM), junk.fn)).rejects.toThrow(BankProblem);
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

  it('reads protocol 1 (org) and 2 (connections, errlist), leaving out what it cannot read', async () => {
    const readAccountSet = (json: unknown) =>
      fetchAccounts(ACCESS, {}, fakeFetch(() => ({ status: 200, body: JSON.stringify(json) })).fn);
    const v1 = await readAccountSet({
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
    const v2 = await readAccountSet({
      errlist: [{ code: 'con.auth', msg: 'Sign in to your bank again' }],
      connections: [{ conn_id: 'C1', name: 'Credit Union', org_id: 'o', sfin_url: 'https://x' }],
      accounts: [{ id: 'B', name: 'Card', conn_id: 'C1', currency: 'CAD', balance: '0', 'balance-date': 1 }],
    });
    expect(v2.errors).toEqual(['Sign in to your bank again']);
    expect(v2.accounts[0]).toMatchObject({ id: 'B', org: 'Credit Union', currency: 'CAD', transactions: [] });
    await expect(readAccountSet(null)).rejects.toThrow(BankProblem);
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

const A: Listed = { id: 'A', name: 'Checking', org: { name: 'Bank' }, currency: 'USD' };
const B: Listed = { id: 'B', name: 'Card', org: { name: 'Bank' }, currency: 'USD' };
/** Each bank account shown for `budget`, with the account it is linked to. */
const linked = (state: ReturnType<ReturnType<typeof device>['state']>, budget: string) =>
  Object.fromEntries(state.accounts(budget).map((a) => [a.id, a.linked]));

describe('what this device keeps', () => {
  it('connects with one claim and one request, and shows the screens no credentials', async () => {
    const kv = memoryKeyValue();
    const f = simplefin([A, B]);
    const bank = device(kv, f);
    expect(bank.state().connected).toBe(false);
    const state = await bank.connect(token(CLAIM));
    expect(f.calls.map((c) => c.url)).toEqual([CLAIM, 'https://bridge.example.org/simplefin/accounts?balances-only=1']);
    expect(state.connected).toBe(true);
    expect(state.accounts('/Budget')).toEqual([
      { id: 'A', label: 'Bank · Checking', linked: null },
      { id: 'B', label: 'Bank · Card', linked: null },
    ]);
    expect(JSON.stringify(state)).not.toMatch(/user123|secret456/);
    expect(kept(kv)).toEqual({
      access: ACCESS,
      accounts: [
        { id: 'A', name: 'Checking', org: 'Bank', currency: 'USD' },
        { id: 'B', name: 'Card', org: 'Bank', currency: 'USD' },
      ],
      links: {},
      imported: {},
    });
  });

  it('keeps the connection when the bank accounts cannot be listed after the claim', async () => {
    const kv = memoryKeyValue();
    const f = fakeFetch(({ init }) =>
      init.method === 'POST' ? { status: 200, body: ACCESS } : { status: 500, body: '' },
    );
    await expect(device(kv, f).connect(token(CLAIM))).rejects.toThrow(/error 500/);
    expect(kept(kv)).toEqual({ access: ACCESS, accounts: [], links: {}, imported: {} });
    expect(device(kv, f).state().connected).toBe(true);
  });

  it('says so when the browser keeps nothing, asking for no accounts', async () => {
    const refuses = () => {
      throw new Error('refused');
    };
    for (const store of [null, { getItem: refuses, setItem: refuses, removeItem: refuses }]) {
      const f = simplefin([A]);
      const bank = device(store, f);
      await expect(bank.connect(token(CLAIM))).rejects.toThrow(/won’t keep the connection \(a private window\?\)/);
      expect(f.calls).toHaveLength(1);
      expect(bank.state().connected).toBe(false);
    }
  });

  it('links one to one, per budget', async () => {
    const kv = memoryKeyValue();
    const bank = device(kv, simplefin([A, B]));
    await bank.connect(token(CLAIM));
    bank.link('/Budget', 'ACC1', 'A');
    bank.link('/Budget', 'ACC2', 'B');
    expect(linked(bank.link('/Other', 'X', 'A'), '/Budget')).toEqual({ A: 'ACC1', B: 'ACC2' });
    expect(kept(kv).links).toEqual({ '/Budget': { ACC1: 'A', ACC2: 'B' }, '/Other': { X: 'A' } });
    // Linking A to ACC2 unlinks it from ACC1, and ACC2's old link goes.
    expect(linked(bank.link('/Budget', 'ACC2', 'A'), '/Budget')).toEqual({ A: 'ACC2', B: null });
    expect(kept(kv).links['/Budget']).toEqual({ ACC2: 'A' });
    expect(linked(bank.link('/Budget', 'ACC2', null), '/Budget')).toEqual({ A: null, B: null });
    expect(kept(kv).links).toEqual({ '/Budget': {}, '/Other': { X: 'A' } });
    expect(linked(bank.state(), '/Other')).toEqual({ A: 'X', B: null });
  });

  it('drops links to bank accounts SimpleFIN no longer lists', async () => {
    const kv = memoryKeyValue();
    const listed = [A, B];
    const f = simplefin(listed);
    const bank = device(kv, f);
    await bank.connect(token(CLAIM));
    bank.link('/Budget', 'ACC1', 'A');
    bank.link('/Budget', 'ACC2', 'B');
    listed.pop();
    expect(linked(await bank.refresh(), '/Budget')).toEqual({ A: 'ACC1' });
    expect(kept(kv).links).toEqual({ '/Budget': { ACC1: 'A' } });
    expect(f.calls).toHaveLength(3);
  });

  it('keeps it in the device storage, and forgets it all on disconnect', async () => {
    const kv = memoryKeyValue();
    const f = simplefin([A, B]);
    const bank = device(kv, f);
    expect(bank.state().accounts('/Budget')).toEqual([]);
    await bank.connect(token(CLAIM));
    bank.link('/Budget', 'ACC1', 'A');
    // Another view of the same browser reads what this one kept.
    expect(linked(device(kv, f).state(), '/Budget')).toEqual({ A: 'ACC1', B: null });
    expect(bank.disconnect().connected).toBe(false);
    expect(kv.getItem('dd.bankImport')).toBe(null);
    await expect(bank.refresh()).rejects.toThrow(BankProblem);
    kv.setItem('dd.bankImport', '{not json');
    expect(bank.state().connected).toBe(false);
    expect(bank.state().accounts('/Budget')).toEqual([]);
  });

  it('starts a pull 30 days back, then a week before the last import, never past 90 days', async () => {
    const clock = { now: 0 };
    const f = simplefin([{ ...A, transactions: [TX] }]);
    const bank = device(memoryKeyValue(), f, clock);
    await bank.connect(token(CLAIM));
    bank.link('/Budget', 'ACC1', 'A');
    const pulled = async () => {
      clock.now = at('2026-11-27', 15);
      const got = await bank.pull('/Budget', US);
      return { file: got.files[0], start: new URL(f.calls[f.calls.length - 1].url).searchParams.get('start-date') };
    };
    const first = await pulled();
    expect(first.start).toBe(String(at('2026-10-28', 0)));
    clock.now = at('2026-11-20', 9);
    bank.imported('/Budget', first.file);
    expect((await pulled()).start).toBe(String(at('2026-11-13', 0)));
    clock.now = at('2026-01-01');
    bank.imported('/Budget', first.file);
    expect((await pulled()).start).toBe(String(at('2026-08-30', 0)));
  });
});

const TX = { id: 't1', posted: at('2026-11-20'), amount: '-12.00', description: 'Lunch' };

describe('a pull', () => {
  it('pulls the linked accounts in one request, the one asked for first, and has each start in its linked account', async () => {
    const kv = memoryKeyValue();
    const clock = { now: at('2026-11-27') };
    const f = simplefin([
      { ...A, transactions: [TX] },
      { ...B, transactions: [{ ...TX, id: 't2' }] },
    ]);
    const bank = device(kv, f, clock);
    await bank.connect(token(CLAIM));
    bank.link('/Budget', 'ACC1', 'A');
    bank.link('/Budget', 'ACC2', 'B');
    f.calls.length = 0;
    const got = await bank.pull('/Budget', US, 'ACC2');
    expect(f.calls).toHaveLength(1);
    expect(got.files.map((x) => x.account.bankAccountId)).toEqual(['B', 'A']);
    expect(got.problems).toEqual([]);
    expect(rememberedAccount(kv, '/Budget', got.files[0].account, ['ACC1', 'ACC2'])).toBe('ACC2');
    expect(rememberedAccount(kv, '/Budget', got.files[1].account, ['ACC1', 'ACC2'])).toBe('ACC1');
    // Once imported, the next pull starts a week before.
    bank.imported('/Budget', got.files[0]);
    expect(kept(kv).imported).toEqual({ '/Budget': { B: at('2026-11-27') } });
    clock.now = at('2026-11-28');
    await bank.pull('/Budget', US);
    expect(f.calls[1].url).toContain(`start-date=${at('2026-10-29', 0)}`);
  });

  it('notes nothing for a file that came from no bank', async () => {
    const kv = memoryKeyValue();
    const file = bankFileAccount(checking([]));
    device(kv, simplefin([])).imported('/Budget', { ...file, account: { ...file.account, fromBank: undefined } });
    expect(kv.getItem('dd.bankImport')).toBe(null);
  });

  it('leaves out an account in another currency, one SimpleFIN did not send, and one with nothing posted', async () => {
    const org = { name: 'Bank' };
    const listed: Listed[] = [
      { ...A, transactions: [TX] },
      { id: 'E', name: 'Euro', org, currency: 'EUR', transactions: [TX] },
      { id: 'Q', name: 'Quiet', org, currency: 'USD', transactions: [{ ...TX, pending: true, posted: 0 }] },
      { id: 'G', name: 'Gone', org, currency: 'USD' },
    ];
    const errors: string[] = [];
    const bank = device(memoryKeyValue(), simplefin(listed, errors));
    await bank.connect(token(CLAIM));
    for (const [acc, id] of [
      ['1', 'A'],
      ['2', 'E'],
      ['3', 'G'],
      ['4', 'Q'],
    ])
      bank.link('/B', acc, id);
    listed.pop();
    errors.push('Bank needs attention');
    const got = await bank.pull('/B', US);
    expect(got.files.map((x) => x.account.bankAccountId)).toEqual(['A']);
    expect(got.problems).toEqual([
      'SimpleFIN: Bank needs attention',
      'Bank · Euro: this account is in EUR and the budget is in USD, so it was left out.',
      'Bank · Gone: SimpleFIN didn’t send this account. Check it at SimpleFIN Bridge.',
      'Bank · Quiet: no posted transactions since 2026-10-28.',
    ]);
  });

  it('refuses to pull with nothing connected or linked, asking nothing of SimpleFIN', async () => {
    const f = simplefin([]);
    const refused = { files: [], problems: [BANK_WORDS.noLinks] };
    expect(await device(null, f).pull('/B', US)).toEqual(refused);
    const bank = device(memoryKeyValue(), f);
    expect(await bank.pull('/B', US)).toEqual(refused);
    expect(f.calls).toHaveLength(0);
    await bank.connect(token(CLAIM));
    f.calls.length = 0;
    expect(await bank.pull('/B', US)).toEqual(refused);
    expect(f.calls).toHaveLength(0);
  });

  it('never rejects: what went wrong comes back as words', async () => {
    const kv = memoryKeyValue();
    await device(kv, simplefin([A])).connect(token(CLAIM));
    device(kv, simplefin([])).link('/B', '1', 'A');
    const offline = createBankImport({ store: kv, fetch: () => Promise.reject(new Error('x')), clock: () => 0 });
    expect(await offline.pull('/B', US)).toEqual({
      files: [],
      problems: ['SimpleFIN couldn’t be reached. Check your connection and try again.'],
    });
    // A day no calendar has: not a problem SimpleFIN's words cover.
    const odd = device(kv, simplefin([{ ...A, transactions: [{ ...TX, posted: 1e20 }] }]));
    expect(await odd.pull('/B', US)).toEqual({
      files: [],
      problems: ['Import from Bank didn’t work. Try again later.'],
    });
  });
});
