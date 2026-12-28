// @vitest-environment happy-dom
// When Dropbox access ends (a 401 on an API call, or a refresh Dropbox refuses), the token is forgotten and the reason
// kept so the landing screen can explain, but every change waiting on this device stays and uploads after reconnecting.
// Includes the calm landing notice with its one way back in.
import '../support/dom';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ACCESS_ENDED_KEY, createDropbox, type Fetch, memoryKept, TOKEN_KEY } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';
import { SITE } from '../../src/engine/prefs/site';
import type { Device } from '../../src/engine/prefs/device';
import { MemoryIO } from '../../src/engine/sync';
import { DROPBOX_SIGNED_OUT, Landing } from '../../src/ui/landing/landing';
import { App } from '../../src/ui/shell/app';
import { installIos } from '../../src/ui/kit';
import { act, render } from '../support/render';
import { createBudget } from '../support/one-budget';
import { Origin } from '../support/origin';
import { BUDGET } from '../support/fixture';
import { FAKE_TOKEN, fakeDropbox } from '../support/fake-dropbox';

installIos();

const roots: string[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  for (const host of hosts.splice(0)) {
    await act(() => render(null, host));
    host.remove();
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** The real Dropbox client over the fake API and the sample budget on disk, with a way to refuse the next API call. */
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'dollar-duty-session-ended-'));
  roots.push(root);
  mkdirSync(join(root, 'YNAB'), { recursive: true });
  cpSync(join(__dirname, '..', 'fixtures', 'Test~D293CE43.ynab4'), join(root, 'YNAB', 'Test~D293CE43.ynab4'), {
    recursive: true,
  });
  const base = fakeDropbox(root);
  let refuse: number | null = null;
  const fetch: Fetch = async (input, init) => {
    if (refuse !== null)
      return new Response(JSON.stringify({ error_summary: 'expired_access_token/' }), { status: refuse });
    return base.fetch(input, init);
  };
  const tokens = memoryKeyValue({ [TOKEN_KEY]: JSON.stringify(FAKE_TOKEN) });
  const dropbox = createDropbox(tokens);
  const origin = new Origin(dropbox.folder({ store: memoryKept(), fetch }));
  const budget = createBudget(origin.tab());
  const draft = () => ({
    add: {
      accountId: '3192A8BB-0172-7830-F16F-9A65B6B6911B',
      transferAccountId: null,
      date: '2026-10-20',
      amount: -25,
      payee: { id: null, name: 'Corner Shop' },
      categoryId: null,
      memo: 'milk',
      cleared: false,
      flag: null,
    },
  });
  const setRefuse = (status: number | null) => {
    refuse = status;
  };
  return { origin, budget, tokens, dropbox, draft, refuse: setRefuse };
}

const waitingRecord = (origin: Origin) =>
  JSON.parse(origin.data.get(`dollar-duty.phone:${BUDGET}`) ?? '{}') as { log?: { steps?: unknown[] } };
const tokenOnDisk = (tokens: { getItem(k: string): string | null }) => tokens.getItem(TOKEN_KEY);

it('a 401 on an API call clears the token, keeps waiting changes, and records why', async () => {
  const s = setup();
  s.budget.open(BUDGET);
  await s.budget.sync();
  expect(s.budget.view()).toMatchObject({ loaded: true, waiting: 0, status: { kind: 'ok' } });
  s.budget.change(s.draft());
  expect(s.budget.view().waiting).toBe(1);

  s.refuse(401);
  await s.budget.sync();
  expect(s.budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'signed-out' } });
  expect(tokenOnDisk(s.tokens)).toBeNull();
  expect(s.tokens.getItem(ACCESS_ENDED_KEY)).toBe('access-ended');
  expect(s.dropbox.accessEnded()).toBe(true);
  expect(s.budget.view().waiting).toBe(1);
  expect(waitingRecord(s.origin).log?.steps?.length).toBeGreaterThan(0);

  // Reconnecting clears the reason and uploads what was waiting.
  s.refuse(null);
  vi.stubGlobal(
    'fetch',
    async () =>
      new Response(
        JSON.stringify({
          access_token: 'new-access',
          refresh_token: 'new-refresh',
          expires_in: 3600,
          account_id: 'dbid:test',
        }),
        { status: 200 },
      ),
  );
  await s.dropbox.finishSignIn({ code: 'c', verifier: 'v', appKey: 'key' });
  expect(tokenOnDisk(s.tokens)).not.toBeNull();
  expect(s.dropbox.accessEnded()).toBe(false);
  await s.budget.sync();
  expect(s.budget.view()).toMatchObject({ waiting: 0, status: { kind: 'ok' } });
});

it('a refresh Dropbox refuses clears the token, keeps waiting changes, and records why', async () => {
  const s = setup();
  s.budget.open(BUDGET);
  await s.budget.sync();
  s.budget.change(s.draft());
  expect(s.budget.view().waiting).toBe(1);
  s.tokens.setItem(TOKEN_KEY, JSON.stringify({ ...FAKE_TOKEN, expiresAt: Date.now() - 1000 }));
  const refreshes: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    refreshes.push(String(url));
    return new Response('invalid_grant', { status: 400 });
  });

  await s.budget.sync();
  expect(refreshes).toEqual(['https://api.dropboxapi.com/oauth2/token']);
  expect(s.budget.view().status).toMatchObject({ kind: 'error', problem: { kind: 'signed-out' } });
  expect(tokenOnDisk(s.tokens)).toBeNull();
  expect(s.tokens.getItem(ACCESS_ENDED_KEY)).toBe('access-ended');
  expect(s.dropbox.accessEnded()).toBe(true);
  expect(s.budget.view().waiting).toBe(1);
  expect(waitingRecord(s.origin).log?.steps?.length).toBeGreaterThan(0);
});

it('says so in the landing screen’s hero, whose buttons reconnect and never ask for a starter budget', async () => {
  const origin = new Origin(new MemoryIO());
  origin.signedIn = false;
  origin.endedByDropbox = true;
  const budget = createBudget(origin.tab());
  const device: Device = {
    settings: origin.settings,
    builtInAppKey: true,
    storageKept: () => origin.kept,
    account: origin.account,
    bank: origin.bank,
    view: origin.view,
    site: SITE,
  };
  const host = document.body.appendChild(document.createElement('div'));
  hosts.push(host);
  await act(() => render(createElement(App, { budgets: budget, device }), host));
  expect(host.querySelector('.landing-hero [role="status"]')?.textContent).toBe(DROPBOX_SIGNED_OUT);
  expect(host.querySelector('.landing .banner')).toBeNull();

  const pressed: string[] = [];
  const page = document.body.appendChild(document.createElement('div'));
  hosts.push(page);
  await act(() =>
    render(
      createElement(Landing, {
        onOpen: () => pressed.push('open'),
        onReconnect: () => pressed.push('reconnect'),
        demoHref: '?demo',
        signedOutByDropbox: true,
      }),
      page,
    ),
  );
  const ways = [...page.querySelectorAll<HTMLButtonElement>('button.landing-btn-primary')];
  expect(ways.map((b) => b.textContent)).toEqual(['Connect Dropbox', 'Connect Dropbox']);
  for (const b of ways) await act(() => b.click());
  expect(pressed).toEqual(['reconnect', 'reconnect']);
});
