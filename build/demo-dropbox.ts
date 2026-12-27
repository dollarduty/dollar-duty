// Dev-only mock of Dropbox's sign-in page for the phone's connect demo (?demo=connect, src/adapters/browser/demo-connect.ts).
// Only `vite` serves it (`apply: 'serve'`), so no build ships it and the real app never sees it. It looks and behaves like
// the OAuth consent step (Allow or Cancel, returning to the app's redirect address with a code or error) and adds a small
// dev panel to choose what the mock account does: no budget or an existing one, sign in or a failed/expired exchange, and
// a normal, slow, offline or failing Dropbox once back in the app.
import type { Plugin } from 'vite';

export const DEMO_DROPBOX_URL = '/__demo/dropbox/authorize';

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#0061ff" />
    <title>Dropbox · mock sign-in</title>
    <style>
      :root { color-scheme: light; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #1e1919; background: #f7f5f2; }
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; padding: max(18px, env(safe-area-inset-top)) 16px max(28px, env(safe-area-inset-bottom)); }
      main { width: min(100%, 420px); margin: 0 auto; }
      .card { background: #fff; border: 1px solid #e6e2dc; border-radius: 16px; padding: 22px 20px 20px; box-shadow: 0 1px 2px rgba(30, 25, 25, .05); }
      .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; }
      .brand svg { width: 30px; height: 30px; flex: none; }
      .brand-name { font-size: 19px; font-weight: 700; letter-spacing: -.02em; }
      .badge { margin-left: auto; padding: 3px 8px; border-radius: 999px; background: #eef4ff; color: #0047b3; font-size: 11px; font-weight: 700; letter-spacing: .02em; text-transform: uppercase; }
      h1 { margin: 0 0 8px; font-size: 21px; line-height: 1.25; letter-spacing: -.02em; }
      .who { margin: 0 0 18px; color: #635c55; font-size: 14px; }
      .scopes { border: 1px solid #e6e2dc; border-radius: 12px; background: #faf9f7; padding: 14px 14px 12px; margin-bottom: 18px; }
      .scopes p { margin: 0 0 8px; font-size: 13px; font-weight: 600; color: #3c3733; }
      .scopes ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.55; color: #3c3733; }
      .actions { display: grid; gap: 9px; }
      button { font: inherit; width: 100%; min-height: 46px; border-radius: 11px; border: 0; font-size: 16px; font-weight: 600; cursor: pointer; }
      button:focus-visible, input:focus-visible + span { outline: 3px solid rgba(0, 97, 255, .35); outline-offset: 2px; }
      .primary { background: #0061ff; color: #fff; }
      .primary:hover { background: #0052d9; }
      .soft { background: #f1efec; color: #1e1919; }
      .soft:hover { background: #e7e3de; }
      .returning { margin: 12px 0 0; font-size: 11px; line-height: 1.4; color: #8a8178; text-align: center; overflow-wrap: anywhere; }
      .mock { margin-top: 18px; border-radius: 16px; border: 1px dashed #c9c0b5; background: #fffdf9; padding: 16px; }
      .mock h2 { display: flex; align-items: center; gap: 8px; margin: 0 0 14px; font-size: 14px; letter-spacing: -.01em; }
      .mock h2 span { padding: 2px 7px; border-radius: 999px; background: #f0e8db; color: #6a5a45; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; }
      fieldset { border: 0; margin: 0 0 14px; padding: 0; min-width: 0; }
      fieldset:last-child { margin-bottom: 0; }
      legend { padding: 0; margin-bottom: 6px; font-size: 12px; font-weight: 700; color: #635c55; text-transform: uppercase; letter-spacing: .04em; }
      label.opt { display: flex; align-items: flex-start; gap: 9px; padding: 7px 0; font-size: 14px; line-height: 1.35; cursor: pointer; }
      label.opt input { margin: 2px 0 0; accent-color: #0061ff; width: 16px; height: 16px; flex: none; }
      .note { margin: 14px 0 0; font-size: 12px; line-height: 1.45; color: #8a8178; }
      .problem { color: #b3261e; font-weight: 600; }
    </style>
  </head>
  <body>
    <main>
      <section class="card" aria-labelledby="title">
        <div class="brand">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path fill="#0061ff" d="M9.5 3.5 2.5 8l7 4.5 7-4.5-7-4.5Zm13 0-7 4.5 7 4.5 7-4.5-7-4.5ZM2.5 17l7 4.5 7-4.5-7-4.5L2.5 17Zm20 0-7 4.5 7 4.5 7-4.5-7-4.5ZM9.5 23l7 4.5 7-4.5-7-4.5-7 4.5Z"/>
          </svg>
          <span class="brand-name">Dropbox</span>
          <span class="badge">Mock · dev only</span>
        </div>
        <h1 id="title">Dollar Duty wants to access your Dropbox</h1>
        <p class="who">Signed in as <strong>demo@example.com</strong></p>
        <div class="scopes">
          <p>Dollar Duty will be able to:</p>
          <ul>
            <li>See and edit files in your Dropbox</li>
            <li>See your basic info</li>
          </ul>
        </div>
        <div class="actions">
          <button class="primary" id="allow" type="button">Allow</button>
          <button class="soft" id="cancel" type="button">Cancel</button>
        </div>
        <p class="returning" id="returning"></p>
      </section>

      <section class="mock" aria-label="Mock options">
        <h2>Mock options <span>dev only</span></h2>
        <fieldset>
          <legend>Dropbox account</legend>
          <label class="opt"><input type="radio" name="folder" value="empty" /> New account — no budgets yet</label>
          <label class="opt"><input type="radio" name="folder" value="existing" /> Existing account — a YNAB budget is in Dropbox</label>
        </fieldset>
        <fieldset>
          <legend>When you tap Allow</legend>
          <label class="opt"><input type="radio" name="allow" value="ok" /> Signs in normally</label>
          <label class="opt"><input type="radio" name="allow" value="exchange-fails" /> Token exchange fails</label>
          <label class="opt"><input type="radio" name="allow" value="expired" /> Sign-in expires before returning</label>
        </fieldset>
        <fieldset>
          <legend>Dropbox after returning to Dollar Duty</legend>
          <label class="opt"><input type="radio" name="network" value="normal" /> Normal</label>
          <label class="opt"><input type="radio" name="network" value="slow" /> Slow (0.5 s per call)</label>
          <label class="opt"><input type="radio" name="network" value="offline" /> Offline</label>
          <label class="opt"><input type="radio" name="network" value="error" /> Error (Dropbox answers 500)</label>
        </fieldset>
        <p class="note">This is a local stand-in for Dropbox’s sign-in page. Allow and Cancel return to Dollar Duty with the same code or error Dropbox would send. Nothing here talks to Dropbox.</p>
      </section>
    </main>
    <script>
      (() => {
        const MOCK_KEY = 'dollar-duty.demo-dropbox';
        const VERIFIER_KEY = 'dollar-duty.dropbox.verifier';
        const defaults = { folder: 'empty', allow: 'ok', network: 'normal' };
        const q = new URLSearchParams(location.search);
        const redirectUri = q.get('redirect_uri');
        const state = q.get('state');
        const returning = document.getElementById('returning');
        const allowBtn = document.getElementById('allow');
        const cancelBtn = document.getElementById('cancel');
        const options = { ...defaults };
        try {
          const saved = JSON.parse(sessionStorage.getItem(MOCK_KEY) || 'null');
          if (saved && typeof saved === 'object') {
            if (saved.folder === 'empty' || saved.folder === 'existing') options.folder = saved.folder;
            if (saved.allow === 'ok' || saved.allow === 'exchange-fails' || saved.allow === 'expired') options.allow = saved.allow;
            if (['normal', 'slow', 'offline', 'error'].includes(saved.network)) options.network = saved.network;
          }
        } catch {}
        for (const [name, value] of Object.entries(options)) {
          const input = document.querySelector('input[name="' + name + '"][value="' + value + '"]');
          if (input) input.checked = true;
        }
        const chosen = () => {
          const pick = (name) => document.querySelector('input[name="' + name + '"]:checked')?.value ?? defaults[name];
          return { folder: pick('folder'), allow: pick('allow'), network: pick('network') };
        };
        const save = (next) => {
          try { sessionStorage.setItem(MOCK_KEY, JSON.stringify(next)); } catch {}
        };
        if (!redirectUri) {
          returning.textContent = 'Open this page from Dollar Duty’s connect demo (?demo=connect).';
          returning.classList.add('problem');
          allowBtn.disabled = true;
          cancelBtn.disabled = true;
          return;
        }
        try {
          const to = new URL(redirectUri);
          returning.textContent = 'Returns to ' + to.host + to.pathname + to.search;
        } catch {
          returning.textContent = 'The return address is not valid.';
          returning.classList.add('problem');
          allowBtn.disabled = true;
          cancelBtn.disabled = true;
          return;
        }
        const go = (kind) => {
          const next = chosen();
          save(next);
          const target = new URL(redirectUri);
          if (state) target.searchParams.set('state', state);
          if (kind === 'cancel') {
            target.searchParams.set('error', 'access_denied');
          } else {
            if (next.allow === 'expired') {
              try { sessionStorage.removeItem(VERIFIER_KEY); } catch {}
            }
            target.searchParams.set('code', 'mock-' + Math.random().toString(36).slice(2, 12));
          }
          location.replace(target.toString());
        };
        allowBtn.addEventListener('click', () => go('allow'));
        cancelBtn.addEventListener('click', () => go('cancel'));
      })();
    </script>
  </body>
</html>`;

export function demoDropbox(): Plugin {
  return {
    name: 'demo-dropbox',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '/').split('?')[0];
        if (path !== DEMO_DROPBOX_URL) return next();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(PAGE);
      });
    },
  };
}
