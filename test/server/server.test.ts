// What the self-hosted server (server/server.ts) promises beyond the storage contract: who it lets in, what it keeps out of
// reach, and that nothing but its own answer is taken for a budget file or a write done.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServerClient } from '../../src/adapters/browser/server';
import { memoryKept } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';
import { createBudgetServer, DELETED } from '../../server/server';
import { budgetServer, PASSWORD } from '../support/budget-server';

type Running = Awaited<ReturnType<typeof budgetServer>>;
let s: Running;
let time = Date.parse('2026-06-01T10:00:00Z');
beforeEach(async () => {
  time = Date.parse('2026-06-01T10:00:00Z');
  s = await budgetServer({ now: () => time });
});
afterEach(() => s.cleanup());

const FILE = '/YNAB/Home~1.ynab4/Budget.ymeta';
const signedIn = async () => {
  const device = s.device();
  await device.account.signIn(PASSWORD);
  return device;
};
const post = (path: string, headers: Record<string, string> = {}, body?: string) =>
  fetch(`${s.origin()}${path}`, { method: 'POST', headers, body });
/** A request with its path exactly as written: fetch would tidy the dots away. */
const raw = (path: string) =>
  new Promise<{ status: number; body: string }>((done, failed) => {
    const { hostname, port } = new URL(s.origin());
    request({ hostname, port, path }, (res) => {
      let body = '';
      res.on('data', (d) => {
        body += d;
      });
      res.on('end', () => done({ status: res.statusCode ?? 0, body }));
    })
      .on('error', failed)
      .end();
  });

describe('signing in', () => {
  it('lets no request reach the folder without a sign-in', async () => {
    mkdirSync(join(s.root, 'YNAB'));
    for (const op of ['entries', 'read', 'write', 'create', 'remove', 'move-folder', 'remove-folder']) {
      const res = await post(`/api/${op}?path=/YNAB&to=/B`, { 'X-Dollar-Duty': '1' }, 'x');
      expect(res.status, op).toBe(401);
    }
    expect(readdirSync(s.root)).toEqual(['YNAB']);
  });

  it('refuses a wrong password and says so', async () => {
    const device = s.device();
    await expect(device.account.signIn('not the password')).rejects.toThrow('That password isn’t right.');
    expect(device.account.signedIn()).toBe(false);
    expect(device.arrived()).toBe(0);
  });

  it('hears no password, the right one included, after ten wrong ones, until 15 minutes pass', async () => {
    const working = await signedIn();
    const device = s.device();
    // At once, so that none can slip in before the others are counted.
    await Promise.allSettled(Array.from({ length: 30 }, () => device.account.signIn('not the password')));
    expect(device.seen.filter((r) => r.status === 403)).toHaveLength(10);
    await expect(device.account.signIn(PASSWORD)).rejects.toThrow(/Too many/);
    // Someone guessing doesn't stop a device already signed in.
    expect(await working.folder.list('/')).toEqual([]);
    time += 15 * 60_000;
    await device.account.signIn(PASSWORD);
    expect(device.account.signedIn()).toBe(true);
  });

  it('keeps a device signed in through a restart, and keeps nothing in its file that would sign another in', async () => {
    const device = await signedIn();
    await s.restart();
    expect(await device.folder.list('/')).toEqual([]);
    const kept = readFileSync(s.sessions, 'utf8');
    expect(kept).not.toContain(device.cookie().split('=')[1]);
    expect(kept).not.toContain(PASSWORD);
  });

  it('signs every device out when the password changes', async () => {
    const device = await signedIn();
    await s.restart('another made-up password');
    await expect(device.folder.list('/')).rejects.toMatchObject({ kind: 'signed-out' });
    expect(device.account.signedIn()).toBe(false);
    expect(device.account.accessEnded()).toBe(true);
  });

  it('ends a sign-in after a year, and when the device signs out', async () => {
    const first = await signedIn();
    const second = await signedIn();
    const cookie = first.cookie();
    first.account.signOut();
    const list = () => post('/api/entries?path=/', { 'X-Dollar-Duty': '1', cookie });
    await expect.poll(async () => (await list()).status).toBe(401);
    expect(await second.folder.list('/')).toEqual([]);
    time += 366 * 86_400_000;
    await expect(second.folder.list('/')).rejects.toMatchObject({ kind: 'signed-out' });
  });

  it('hides the cookie from scripts and other sites, and sends it over HTTPS alone but on this computer', async () => {
    const ask = async (host: string) =>
      new Promise<string>((done, failed) => {
        const { hostname, port } = new URL(s.origin());
        const req = request(
          { hostname, port, path: '/api/sign-in', method: 'POST', headers: { host, 'X-Dollar-Duty': '1' } },
          (res) => {
            res.resume();
            done(String(res.headers['set-cookie']));
          },
        );
        req.on('error', failed).end(PASSWORD);
      });
    const away = await ask('budget.example');
    for (const flag of ['HttpOnly', 'SameSite=Strict', 'Secure']) expect(away).toContain(flag);
    // Safari drops a Secure cookie from http://localhost.
    expect(await ask('localhost:8484')).not.toContain('Secure');
  });

  it('refuses another site’s form, which can carry no header of the app’s', async () => {
    const device = await signedIn();
    const res = await post(`/api/write?path=${FILE}`, { cookie: device.cookie() }, 'x');
    expect(res.status).toBe(403);
    expect(readdirSync(s.root)).toEqual([]);
    // And the browser that asks whether it may send one is not told yes.
    const asked = await fetch(`${s.origin()}/api/write`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://a.example' },
    });
    expect(asked.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('won’t start with a short password', () => {
    expect(() => createBudgetServer({ folder: s.root, password: 'short', sessions: s.sessions, app: s.work })).toThrow(
      /at least 12/,
    );
  });
});

describe('the folder', () => {
  it('has one winner when many devices create one file at once', async () => {
    const devices = await Promise.all(Array.from({ length: 8 }, signedIn));
    const settled = await Promise.allSettled(devices.map((d, i) => d.folder.create(FILE, `device ${i}`)));
    const won = settled.flatMap((r, i) => (r.status === 'fulfilled' ? [i] : []));
    expect(won).toHaveLength(1);
    expect(readFileSync(join(s.root, FILE), 'utf8')).toBe(`device ${won[0]}`);
  });

  it('is all a device can reach, however the path is written', async () => {
    const { folder } = await signedIn();
    for (const path of ['/../secret.txt', '../secret.txt', '/YNAB/../../secret.txt', '\\..\\secret.txt'])
      await expect(folder.read(path), path).rejects.toThrow();
    await folder.write('/../../written.txt', 'x');
    expect(readdirSync(s.root)).toEqual(['written.txt']);
    expect(existsSync(join(s.work, 'written.txt'))).toBe(false);
  });

  it('keeps a deleted budget aside, out of the app’s sight and reach', async () => {
    const { folder } = await signedIn();
    await folder.write(FILE, 'meta');
    await folder.removeFolder('/YNAB/Home~1.ynab4');
    expect(await folder.list('/')).toEqual(['YNAB']);
    const [kept] = readdirSync(join(s.root, DELETED));
    expect(kept).toContain('Home~1.ynab4');
    expect(readFileSync(join(s.root, DELETED, kept, 'Budget.ymeta'), 'utf8')).toBe('meta');
    await expect(folder.read(`/${DELETED}/${kept}/Budget.ymeta`)).rejects.toThrow();
    await expect(folder.read(`/YNAB/../${DELETED.toUpperCase()}/${kept}/Budget.ymeta`)).rejects.toThrow();
    await expect(folder.removeFolder('/')).rejects.toThrow();
  });

  it('sends a file again only when it changed, even by YNAB 4 beside it', async () => {
    const device = await signedIn();
    await device.folder.write(FILE, 'one');
    const reads = () => device.seen.filter((r) => r.op === '/api/read').map((r) => r.status);
    expect(await device.folder.read(FILE)).toBe('one');
    expect(await device.folder.read(FILE)).toBe('one');
    writeFileSync(join(s.root, FILE), 'two');
    expect(await device.folder.read(FILE)).toBe('two');
    expect(reads()).toEqual([200, 204, 200]);
  });

  it('says nothing of where the folder is on this computer', async () => {
    const device = await signedIn();
    await device.folder.create(FILE, 'x');
    const res = await post(`/api/create?path=${FILE}`, { 'X-Dollar-Duty': '1', cookie: device.cookie() }, 'y');
    expect(res.status).toBe(409);
    expect(await res.text()).not.toContain(s.root);
  });
});

describe('the client', () => {
  it('takes only the server’s own answer for a write done: a proxy’s sign-in page is not one', async () => {
    const { folder, account } = createServerClient({
      keys: memoryKeyValue({}),
      store: memoryKept(),
      name: 'home',
      arrive: () => undefined,
      fetch: async () => new Response('<h1>Sign in to the proxy</h1>', { status: 200 }),
    });
    await expect(folder.create(FILE, 'x')).rejects.toMatchObject({ kind: 'transport' });
    await expect(folder.write(FILE, 'x')).rejects.toMatchObject({ kind: 'transport' });
    await expect(folder.read(FILE)).rejects.toMatchObject({ kind: 'transport' });
    await expect(folder.list('/')).rejects.toMatchObject({ kind: 'transport' });
    await expect(account.signIn(PASSWORD)).rejects.toThrow();
    expect(account.signedIn()).toBe(false);
  });

  it('keeps the sign-in when the server can’t be reached', async () => {
    const device = await signedIn();
    s.origin();
    const { keys } = device;
    const offline = createServerClient({
      keys,
      store: memoryKept(),
      name: 'home',
      arrive: () => undefined,
      fetch: () => Promise.reject(new TypeError('Load failed')),
    });
    await expect(offline.folder.list('/')).rejects.toMatchObject({ kind: 'transport' });
    expect(offline.account.signedIn()).toBe(true);
  });
});

describe('the app’s pages', () => {
  const page = async (path: string) => {
    const res = await fetch(`${s.origin()}${path}`);
    return [res.status, await res.text()];
  };
  it('serves each view at its own paths, and 404 for a file that isn’t there', async () => {
    expect(await page('/')).toEqual([200, 'the phone page']);
    for (const path of ['/budget', '/accounts/some-id', '/desktop/'])
      expect(await page(path)).toEqual([200, 'the desktop page']);
    expect(await page('/assets/app-1a2b.js')).toEqual([200, 'the script']);
    expect((await page('/assets/app-old.js'))[0]).toBe(404);
  });

  it('serves nothing outside the app, and a bad address stops nothing', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%E0%A4%A']) {
      const { status, body } = await raw(path);
      expect(status, path).toBeGreaterThanOrEqual(400);
      expect(body).not.toContain('outside');
    }
    expect((await page('/'))[0]).toBe(200);
  });
});
