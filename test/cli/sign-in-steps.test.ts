// Signing in to Dropbox in two commands, with the person's code in between: the first run is gone by the time it comes.
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { runCli } from '../../src/cli/main';

afterEach(() => vi.unstubAllGlobals());

it('sign-in --start, then --finish in another run, trades the code with the verifier of the first', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dollar-duty-sign-in-'));
  const state = join(dir, 'state.json');
  const begun = join(dir, 'sign-in.json');
  const run = async (...args: string[]) => {
    const lines: string[] = [];
    await runCli([...args, '--state', state, '--app-key', 'app'], { out: (t) => lines.push(t) });
    return lines.join('\n');
  };
  await expect(run('sign-in', '--finish', 'CODE')).rejects.toThrow(/--start first/);

  const { url } = JSON.parse(await run('sign-in', '--start', '--json'));
  const challenge = new URL(url).searchParams.get('code_challenge');
  expect(statSync(begun).mode & 0o777).toBe(0o600);
  const { verifier } = JSON.parse(readFileSync(begun, 'utf8'));

  const asked: URLSearchParams[] = [];
  let ok = false;
  vi.stubGlobal('fetch', async (to: string, init: { body: URLSearchParams }) => {
    if (!String(to).endsWith('/oauth2/token')) return new Response(JSON.stringify({ email: 'someone@example.com' }));
    asked.push(init.body);
    return ok
      ? new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 14400 }))
      : new Response('invalid_grant', { status: 400 });
  });
  await expect(run('sign-in', '--finish', 'WRONG')).rejects.toThrow(/copied whole/);
  expect(existsSync(begun)).toBe(true);
  ok = true;
  expect(await run('sign-in', '--finish', 'CODE')).toContain('someone@example.com');
  expect(asked[1].get('code')).toBe('CODE');
  expect(asked[1].get('code_verifier')).toBe(verifier);
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))).toString(
    'base64url',
  );
  expect(digest).toBe(challenge);
  expect(existsSync(begun)).toBe(false);
});
