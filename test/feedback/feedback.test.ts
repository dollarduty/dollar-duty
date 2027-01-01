// Feedback (src/feedback, worker/index.ts): what the Worker takes and stores, and how the app reads its answers.
import { describe, expect, it } from 'vitest';
import { type Context, deviceKind, type Feedback, MAX_ERROR_MESSAGE, readFeedback } from '../../src/feedback/message';
import { reportDetails, sendFeedback } from '../../src/feedback/send';
import { type D1, storeFeedback } from '../../worker/index';

const good: Feedback = {
  text: 'Love it',
  version: '1.2.0',
  commit: 'abc1234',
  built: '2026-10-27',
  device: 'iphone',
  homeScreen: true,
};

const context: Context = {
  view: 'phone',
  screen: 'budget',
  window: '390x844',
  rules: 'nynab',
  sync: 'error-offline',
  error: 'TypeError at index-ab12.js:1:2345',
  errorMessage: 'Cannot change the id of an item',
  recent: [{ what: 'money-moved', ago: 12 }],
};

describe('a feedback message', () => {
  it('keeps only its own fields, so nothing else from the page is stored', () => {
    expect(readFeedback({ ...good, text: '  Love it  ', budget: 'My Budget', amount: 400 })).toEqual(good);
  });

  it('is refused when empty, too long or of an unknown device', () => {
    expect(readFeedback({ ...good, text: '   ' })).toBeNull();
    expect(readFeedback({ ...good, text: 'x'.repeat(4001) })).toBeNull();
    expect(readFeedback({ ...good, device: 'toaster' })).toBeNull();
    expect(readFeedback(null)).toBeNull();
  });

  it('names the device coarsely, telling an iPad that asks for the desktop site by its touch screen', () => {
    expect(deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('iphone');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ipad');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('desktop');
    expect(deviceKind('Mozilla/5.0 (Linux; Android 15)', 5)).toBe('android');
  });
});

describe('a problem report’s context', () => {
  it('goes through with only its own fields', () => {
    expect(readFeedback({ ...good, context: { ...context, budget: 'My Budget' } })?.context).toEqual(context);
  });

  it('still takes a report from a build before error messages were carried', () => {
    const { errorMessage: _, ...older } = context;
    expect(readFeedback({ ...good, context: older })?.context).toEqual(older);
  });

  it('is refused when anything in it is of the wrong shape or kind', () => {
    for (const bad of [
      { screen: 'My Budget' },
      { sync: 'Can’t read Groceries' },
      { error: 'TypeError: Groceries is not a function' },
      { error: `TypeError${' at index-ab12.js:1:1'.repeat(9)}` },
      { errorMessage: 'two\nlines' },
      { errorMessage: 'x'.repeat(MAX_ERROR_MESSAGE + 1) },
      { recent: [{ what: 'Paid Acme $40', ago: 1 }] },
      { recent: Array.from({ length: 21 }, () => ({ what: 'undone', ago: 1 })) },
    ])
      expect(readFeedback({ ...good, context: { ...context, ...bad } })).toBeNull();
  });

  it('is shown in full before it is sent', () => {
    const shown = reportDetails({ ...good, context })
      .map((d) => d.value)
      .join('\n');
    for (const part of [
      '1.2.0',
      'abc1234',
      '2026-10-27',
      'iPhone',
      'installed app',
      'budget',
      'phone view',
      '390x844',
      'nYNAB',
      'error offline',
      'TypeError at index-ab12.js:1:2345',
      'Cannot change the id of an item',
      'money moved (12s)',
    ])
      expect(shown).toContain(part);
  });
});

describe('the Worker', () => {
  const post = (body: unknown, method = 'POST') =>
    new Request('https://site/feedback', { method, body: method === 'POST' ? JSON.stringify(body) : undefined });
  const fakeDb = (full = false) => {
    const rows: unknown[][] = [];
    const db: D1 = {
      prepare: () => ({
        bind: (...values) => ({
          run: async () => {
            if (full) return { meta: { changes: 0 } };
            rows.push(values);
            return { meta: { changes: 1 } };
          },
        }),
      }),
    };
    return { db, rows };
  };

  it('stores good feedback with only its fields', async () => {
    const { db, rows } = fakeDb();
    expect((await storeFeedback(post(good), db)).status).toBe(204);
    expect(rows).toHaveLength(1);
    expect(rows[0].slice(1, 8)).toEqual(['Love it', '1.2.0', 'abc1234', '2026-10-27', 'iphone', 1, null]);
  });

  it('stops reading a body past its limit, whatever size the sender states or leaves out', async () => {
    const { db, rows } = fakeDb();
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(to) {
        sent += 1000;
        if (sent > 1_000_000) to.close();
        else to.enqueue(new Uint8Array(1000).fill(32));
      },
    });
    const request = new Request('https://site/feedback', {
      method: 'POST',
      body: endless,
      duplex: 'half',
    } as RequestInit);
    expect(request.headers.get('Content-Length')).toBeNull();
    expect((await storeFeedback(request, db)).status).toBe(413);
    expect(sent).toBeLessThan(40_000);
    expect(rows).toEqual([]);
  });

  it('refuses what is not JSON, and reads a letter split between two pieces', async () => {
    const { db, rows } = fakeDb();
    expect((await storeFeedback(new Request('https://site/feedback', { method: 'POST', body: '{' }), db)).status).toBe(
      400,
    );
    const bytes = new TextEncoder().encode(JSON.stringify({ ...good, text: 'é' }));
    const at = bytes.indexOf(0xc3) + 1;
    const pieces = new ReadableStream<Uint8Array>({
      start(to) {
        to.enqueue(bytes.slice(0, at));
        to.enqueue(bytes.slice(at));
        to.close();
      },
    });
    expect(
      (
        await storeFeedback(
          new Request('https://site/feedback', { method: 'POST', body: pieces, duplex: 'half' } as RequestInit),
          db,
        )
      ).status,
    ).toBe(204);
    expect(rows[0][1]).toBe('é');
  });

  it('stores a report’s context as JSON, and answers 429 once an hour holds its limit', async () => {
    const { db, rows } = fakeDb();
    expect((await storeFeedback(post({ ...good, context }), db)).status).toBe(204);
    expect(JSON.parse(rows[0][7] as string)).toEqual(context);
    expect((await storeFeedback(post(good), fakeDb(true).db)).status).toBe(429);
  });

  it('refuses bad feedback, other methods, and answers 503 before the database exists', async () => {
    const { db, rows } = fakeDb();
    expect((await storeFeedback(post({ text: '' }), db)).status).toBe(400);
    expect((await storeFeedback(post(null, 'GET'), db)).status).toBe(405);
    expect((await storeFeedback(post(good), undefined)).status).toBe(503);
    expect(rows).toHaveLength(0);
  });
});

describe('sending from the app', () => {
  const answering = (status: number) => (async () => new Response(null, { status })) as typeof fetch;

  it('says when too much is coming in', async () => {
    expect(await sendFeedback(good, answering(429))).toBe('busy');
  });

  it('tells sent, not set up, failed and offline apart', async () => {
    expect(await sendFeedback(good, answering(204))).toBe('sent');
    expect(await sendFeedback(good, answering(503))).toBe('not-set-up');
    expect(await sendFeedback(good, answering(500))).toBe('failed');
    expect(
      await sendFeedback(good, (async () => {
        throw new TypeError('offline');
      }) as typeof fetch),
    ).toBe('offline');
  });
});
