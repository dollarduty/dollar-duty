// Help in both views: the title bar's menu, the addresses it opens, and the docs pages (/docs) they lead to.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { helpItems } from '../../src/desktop/app/help-items';
import { accountItems, isHelpKey, shortcuts } from '../../src/desktop/model/menubar';
import { DESKTOP_PAGES } from '../../src/desktop/model/routes';
import { DOC_PAGES, docHref, docPlace, partId, searchDocs } from '../../src/ui/landing/docs-pages';
import { helpHref } from '../../src/views/help';
import { route } from '../../worker/index';

const names = (items: ReturnType<typeof helpItems> | ReturnType<typeof accountItems>) =>
  items.flatMap((i) => (typeof i === 'object' ? [i.name] : []));

describe('the Help menu', () => {
  it('holds what to read, then the ways to write', () => {
    expect(names(helpItems(true))).toEqual(['topics', 'shortcuts', 'whats-new', 'copy-prompt', 'feedback', 'report']);
    expect(names(helpItems(false))).not.toContain('whats-new');
  });

  it('is the one place for them: the account menu no longer has them', () => {
    const account = names(accountItems({ amountsHidden: false }));
    for (const n of ['shortcuts', 'report']) expect(account).not.toContain(n);
  });

  it('opens on "?" alone, and Keyboard shortcuts says so', () => {
    const key = { key: '?', metaKey: false, ctrlKey: false, altKey: false };
    expect(isHelpKey(key)).toBe(true);
    expect(isHelpKey({ ...key, metaKey: true })).toBe(false);
    expect(isHelpKey({ ...key, key: '/' })).toBe(false);
    expect(shortcuts(true).some((s) => s.keys === '?')).toBe(true);
  });
});

const site = (path: string) => {
  const assets = { fetch: async (r: Request) => new Response(new URL(r.url).pathname) } as never;
  return route(new Request(`https://dollarduty.org${path}`), assets);
};

describe('the docs', () => {
  it('have the page each desktop page opens', () => {
    for (const p of DESKTOP_PAGES) {
      const { pathname, hash } = new URL(helpHref(p), 'https://dollarduty.org');
      if (pathname !== '/docs') expect(docHref(docPlace(pathname, hash))).toBe(helpHref(p));
    }
    expect(helpHref('budget')).toBe('/docs/budgeting');
    expect(helpHref()).toBe('/docs');
  });

  it('are served at /docs and under it, by the Worker first', async () => {
    for (const path of ['/docs', '/docs/', '/docs/budgeting']) expect(await (await site(path)).text()).toBe('/docs');
    const config = readFileSync(new URL('../../wrangler.jsonc', import.meta.url), 'utf8');
    for (const path of ['"/docs"', '"/docs/*"', '"/help"', '"/help/"']) expect(config).toContain(path);
  });

  it('answer the links the old help page had', async () => {
    for (const path of ['/help', '/help/']) {
      const moved = await site(path);
      expect([moved.status, moved.headers.get('Location')]).toEqual([301, 'https://dollarduty.org/docs']);
    }
    for (const id of [
      'start',
      'budgeting',
      'transactions',
      'ynab',
      'actual',
      'ynab4',
      'numbers',
      'overspending',
      'sync',
      'undo',
      'contact',
    ]) {
      expect(docPlace('/docs', `#${id}`)).toEqual({ page: id });
    }
  });

  it('open at a part by its heading, and at the first page for an address that names none', () => {
    for (const page of DOC_PAGES) {
      const parts = page.parts.flatMap((p) => partId(p) ?? []);
      expect(new Set(parts).size).toBe(parts.length);
      for (const part of parts) expect(docPlace(`/docs/${page.id}`, `#${part}`)).toEqual({ page: page.id, part });
    }
    expect(docPlace('/docs/nothing-here', '')).toEqual({ page: DOC_PAGES[0].id });
  });

  it('are searched by title, then heading, then text, with every word typed', () => {
    const found = (q: string) => searchDocs(q).map((h) => [h.page.id, h.part?.heading]);
    expect(found('reconcile')[0]).toEqual(['transactions', 'Reconcile']);
    expect(found('credit cards')[0]).toEqual(['overspending', undefined]);
    expect(found('offline upload')).toEqual([['sync', 'Without a connection']]);
    expect(found("can't be opened")).toEqual([['ynab4', 'Where the budget has to be']]);
    expect(found('zebra')).toEqual([]);
    expect(found('  ')).toEqual([]);
  });
});
