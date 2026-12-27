// Signing in where there is no page for Dropbox to send the person back to (the command line): Dropbox shows the code,
// and neither the sign-in page nor the exchange of the code may name a redirect, or Dropbox refuses the exchange.
import { afterEach, expect, it, vi } from 'vitest';
import { createDropbox, signInErrorWords, TOKEN_KEY } from '../../src/adapters/dropbox';
import { memoryKeyValue } from '../../src/engine/kv';

afterEach(() => vi.unstubAllGlobals());

it('signs in with a pasted code: no redirect asked for or sent, and the token kept under its key', async () => {
  const tokens = memoryKeyValue();
  const dropbox = createDropbox(tokens);
  const { url, verifier } = await dropbox.beginSignIn('key');
  expect(new URL(url).searchParams.has('redirect_uri')).toBe(false);
  expect(new URL(url).searchParams.get('client_id')).toBe('key');

  const sent: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    sent.push(init.body as URLSearchParams);
    return new Response(
      JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 3600, account_id: 'dbid:x' }),
    );
  });
  await dropbox.finishSignIn({ code: 'pasted', verifier, appKey: 'key' });
  expect(sent[0].has('redirect_uri')).toBe(false);
  expect(sent[0].get('code_verifier')).toBe(verifier);
  expect(dropbox.signedIn()).toBe(true);
  expect(JSON.parse(tokens.getItem(TOKEN_KEY)!)).toMatchObject({
    refreshToken: 'r',
    appKey: 'key',
    accountId: 'dbid:x',
  });
});

it('says a failed token exchange in plain words, not the HTTP response', async () => {
  const dropbox = createDropbox(memoryKeyValue());
  const { verifier } = await dropbox.beginSignIn('key');
  vi.stubGlobal('fetch', async () => new Response('invalid_grant', { status: 400 }));
  await expect(dropbox.finishSignIn({ code: 'c', verifier, appKey: 'key' })).rejects.toThrow(
    'Couldn’t finish signing in to Dropbox. Please try again.',
  );
});

it('turns Dropbox’s sign-in error codes into plain sentences, never showing the raw code', () => {
  expect(signInErrorWords('access_denied')).toBe('Dropbox sign-in was cancelled. Try again to connect.');
  expect(signInErrorWords('temporarily_unavailable')).toBe(
    'Dropbox sign-in is unavailable right now. Please try again.',
  );
  expect(signInErrorWords('some_other_code')).toBe('Dropbox sign-in didn’t finish. Please try again.');
  expect(signInErrorWords(null)).toBe('Dropbox sign-in didn’t finish. Please try again.');
  for (const code of ['access_denied', 'temporarily_unavailable', 'some_other_code'])
    expect(signInErrorWords(code)).not.toContain('_');
});
