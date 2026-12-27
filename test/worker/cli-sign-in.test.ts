// The command line's Dropbox sign-in comes back to / like the app's (Dropbox allows one address), and the site sends it
// on to the command line's listener on this computer (src/engine/prefs/site.ts cliSignInReturn).
import { describe, expect, it } from 'vitest';
import { route } from '../../worker/index';

// As Cloudflare serves them: a page asked for by its .html name is a redirect to the name without it.
const assets = {
  fetch: async (r: Request) => {
    const { pathname } = new URL(r.url);
    return pathname.endsWith('.html')
      ? new Response(null, { status: 307, headers: { Location: pathname.slice(0, -5) } })
      : new Response(pathname);
  },
};

async function answer(url: string): Promise<string> {
  const r = await route(new Request(url, { headers: { 'Sec-Fetch-Mode': 'navigate' } }), assets);
  if (r.status >= 300 && r.status < 400) return `→ ${r.status} ${r.headers.get('Location')}`;
  return `asset ${await r.text()}`;
}

describe('the pages beside the app', () => {
  it('sends the old AI assistants page, which older npm packages link to, home, and serves the command line as its file', async () => {
    expect(await answer('https://dollarduty.org/agents')).toBe('→ 301 https://dollarduty.org/');
    expect(await answer('https://dollarduty.org/agents/')).toBe('→ 301 https://dollarduty.org/');
    expect(await answer('https://dollarduty.org/cli/duty.mjs')).toBe('asset /cli/duty.mjs');
  });

  it('serves the privacy page the same way', async () => {
    expect(await answer('https://dollarduty.org/privacy')).toBe('asset /privacy');
    expect(await answer('https://dollarduty.org/privacy/')).toBe('asset /privacy');
  });
});

describe("the command line's sign-in return", () => {
  it('goes on to the listener on this computer, with the code and state', async () => {
    expect(await answer('https://dollarduty.org/?code=abc123&state=cli:51234:AbCdEfGhIjKlMnOp_-12')).toBe(
      '→ 302 http://127.0.0.1:51234/dropbox?code=abc123&state=cli:51234:AbCdEfGhIjKlMnOp_-12',
    );
  });

  it('passes a refusal on too, so the command line can say why', async () => {
    expect(await answer('https://dollarduty.org/?error=access_denied&state=cli:51234:AbCdEfGhIjKlMnOp_-12')).toBe(
      '→ 302 http://127.0.0.1:51234/dropbox?error=access_denied&state=cli:51234:AbCdEfGhIjKlMnOp_-12',
    );
  });

  it("leaves the app's own sign-in, and anything that only looks like the command line's, to the page", async () => {
    expect(await answer('https://dollarduty.org/?code=abc123')).toBe('asset /');
    expect(await answer('https://dollarduty.org/?code=abc123&state=other')).toBe('asset /');
    // A privileged port, a short nonce, or a host in the state never redirect.
    expect(await answer('https://dollarduty.org/?code=abc123&state=cli:80:AbCdEfGhIjKlMnOp_-12')).toBe('asset /');
    expect(await answer('https://dollarduty.org/?code=abc123&state=cli:51234:short')).toBe('asset /');
    expect(await answer('https://dollarduty.org/?code=abc123&state=cli:51234:AbCdEfGhIjKlMnOp@evil.example')).toBe(
      'asset /',
    );
    // No code and no error: not a sign-in return.
    expect(await answer('https://dollarduty.org/?state=cli:51234:AbCdEfGhIjKlMnOp_-12')).toBe('asset /');
  });
});
