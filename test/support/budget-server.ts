// The self-hosted server (server/server.ts) on a free port over a temp folder, and devices that reach it through the
// app's own client (src/adapters/browser/server.ts), each with its own cookie as its own browser would have.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServerClient } from '../../src/adapters/browser/server';
import { type Fetch, memoryKept } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';
import { createBudgetServer } from '../../server/server';

export const PASSWORD = 'a made-up password';

export async function budgetServer(o: { now?: () => number } = {}) {
  const work = mkdtempSync(join(tmpdir(), 'dollar-duty-server-'));
  const root = join(work, 'budgets');
  const app = join(work, 'app');
  mkdirSync(root);
  mkdirSync(join(app, 'desktop'), { recursive: true });
  mkdirSync(join(app, 'assets'));
  writeFileSync(join(app, 'index.html'), 'the phone page');
  writeFileSync(join(app, 'desktop', 'index.html'), 'the desktop page');
  writeFileSync(join(app, 'assets', 'app-1a2b.js'), 'the script');
  writeFileSync(join(work, 'secret.txt'), 'outside');
  const sessions = join(work, 'state', 'sessions.json');
  let server: Server;
  let origin = '';
  const start = async (password = PASSWORD) => {
    server = createBudgetServer({ folder: root, password, sessions, app, now: o.now });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  const stop = () =>
    new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  await start();

  /** A device with its own cookie jar. `seen` lists what it asked and how it was answered. */
  const device = () => {
    let cookie = '';
    const seen: { op: string; status: number }[] = [];
    const fetch: Fetch = async (input, init) => {
      const url = new URL(String(input), origin);
      const res = await globalThis.fetch(url, { ...init, headers: { ...init?.headers, ...(cookie && { cookie }) } });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      seen.push({ op: url.pathname, status: res.status });
      return res;
    };
    const keys = memoryKeyValue({});
    let arrived = 0;
    const client = createServerClient({ keys, store: memoryKept(), name: 'home', arrive: () => arrived++, fetch });
    return { ...client, keys, seen, cookie: () => cookie, arrived: () => arrived };
  };
  return {
    root,
    work,
    sessions,
    origin: () => origin,
    device,
    restart: async (password?: string) => {
      await stop();
      await start(password);
    },
    cleanup: async () => {
      await stop();
      rmSync(work, { recursive: true, force: true });
    },
  };
}
