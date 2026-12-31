// The self-hosted Dollar Duty server: the app, and the budgets in one folder on this computer, for a person who wants no
// cloud provider at all (docs/self-hosting.md). It stands beside the site's Worker (worker/index.ts), whose routes it shares.
//
// The budget's rule here is the storage contract (docs/storage.md): this one process is how every phone and browser reaches the
// folder, and `create` is the local folder's, which the file system itself refuses to do twice.
//
// Every request to /api is a POST with the X-Dollar-Duty header. The offline worker leaves POSTs alone, so a budget file
// is never answered from its cache; and another site's page can't send the header without this server's permission, which it never gives.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join, posix, resolve, sep } from 'node:path';
import { localFolder } from '../src/adapters/local';
import { StoreFailure } from '../src/engine/sync/io';
import { route } from '../worker/index';

export interface ServerOptions {
  /** The folder that holds the budgets' /YNAB folder, as a Dropbox would. */
  folder: string;
  /** What a person types to sign a device in. */
  password: string;
  /** Where the signed-in devices are kept, so a restart signs nobody out. Holds no password and no usable cookie. */
  sessions: string;
  /** The built app (npm run build:server). */
  app: string;
  now?: () => number;
}

export const MIN_PASSWORD = 12;
export const SESSION_COOKIE = 'dollar_duty_session';
/** Deleted budgets go here, inside the folder, rather than away: there is no dropbox.com to restore them from. */
export const DELETED = '.dollar-duty-deleted';

const SESSION_DAYS = 365;
const DAY = 86_400_000;
/** Wrong passwords allowed, from anyone, in the window; then no sign-in is heard until it passes. */
const TRIES = 10;
const TRY_WINDOW = 15 * 60_000;
const MAX_FILE = 256 * 1024 * 1024;
const MAX_PASSWORD = 4096;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const STATUS: Record<StoreFailure['kind'], number> = {
  'signed-out': 401,
  conflict: 409,
  'no-space': 507,
  transport: 502,
};

class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A device's sign-in: kept as a hash made with the password, so the file gives no way in and a new password ends every one. */
function sessionStore(file: string, password: string, now: () => number) {
  const read = (): Record<string, number> => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Record<string, number>;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw e;
    }
  };
  const kept = new Map(Object.entries(read()));
  const save = () => {
    mkdirSync(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(Object.fromEntries(kept)), { mode: 0o600 });
    renameSync(temp, file);
  };
  const id = (token: string) => createHmac('sha256', password).update(token).digest('hex');
  const live = (at: number | undefined) => at !== undefined && now() - at < SESSION_DAYS * DAY;
  return {
    begin(): string {
      for (const [key, at] of kept) if (!live(at)) kept.delete(key);
      const token = randomBytes(32).toString('base64url');
      kept.set(id(token), now());
      save();
      return token;
    },
    has: (token: string) => token !== '' && live(kept.get(id(token))),
    end(token: string) {
      if (kept.delete(id(token))) save();
    },
  };
}

function cookieOf(req: IncomingMessage): string {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === SESSION_COOKIE) return value ?? '';
  }
  return '';
}

/** Only this computer's own address may go without HTTPS: the app itself needs a secure page anywhere else. */
const isLocal = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);

async function bodyOf(req: IncomingMessage, most: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > most) throw new Refused(413, 'That file is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const digest = (data: string | Uint8Array) => createHash('sha256').update(data).digest();

export function createBudgetServer(options: ServerOptions): Server {
  const { password, now = Date.now } = options;
  if (password.length < MIN_PASSWORD) throw new Error(`The password needs at least ${MIN_PASSWORD} characters.`);
  const io = localFolder(options.folder);
  const sessions = sessionStore(options.sessions, password, now);
  const appRoot = resolve(options.app);
  let wrong: number[] = [];

  const send = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };

  const cookie = (req: IncomingMessage, token: string, seconds: number) =>
    `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${isLocal(req.headers.host) ? '' : '; Secure'}`;

  async function signIn(req: IncomingMessage, res: ServerResponse) {
    const given = await bodyOf(req, MAX_PASSWORD);
    wrong = wrong.filter((at) => now() - at < TRY_WINDOW);
    if (wrong.length >= TRIES) throw new Refused(429, 'Too many wrong passwords. Wait 15 minutes and try again.');
    if (!timingSafeEqual(digest(given), digest(password))) {
      wrong.push(now());
      throw new Refused(403, 'That password isn’t right.');
    }
    send(res, 200, {}, { 'Set-Cookie': cookie(req, sessions.begin(), (SESSION_DAYS * DAY) / 1000) });
  }

  /** A path in the folder. The deleted budgets' own folder is out of the app's reach. */
  function pathOf(query: URLSearchParams, name = 'path'): string {
    const given = query.get(name);
    if (given === null || given.includes('\0')) throw new Refused(400, `Missing ${name}.`);
    const path = posix.normalize(`/${given.replaceAll('\\', '/')}`);
    if (path.split('/')[1]?.toLowerCase() === DELETED) throw new Refused(400, 'That folder is the server’s own.');
    return path;
  }

  /** Moves a budget out of sight rather than deleting it. One already gone is no error (io.ts). */
  async function removeFolder(path: string) {
    if (path === '/') throw new Refused(400, 'The whole folder can’t be deleted.');
    const name = posix.basename(path);
    const there = await io.entries(posix.dirname(path));
    if (!there.some((e) => e.folder && e.name === name)) return;
    await mkdir(join(options.folder, DELETED), { recursive: true });
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
    await io.moveFolder(path, `/${DELETED}/${stamp} ${randomBytes(3).toString('hex')} ${name}`);
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    // How the app knows the answer is this server's: a proxy's own sign-in page, with its 200, must not pass for a write done.
    res.setHeader('X-Dollar-Duty', '1');
    if (req.method !== 'POST') throw new Refused(405, 'Only POST.');
    if (req.headers['x-dollar-duty'] === undefined) throw new Refused(403, 'Not from the app.');
    const op = url.pathname.slice('/api/'.length);
    const q = url.searchParams;
    if (op === 'sign-in') return signIn(req, res);
    const token = cookieOf(req);
    if (!sessions.has(token)) throw new StoreFailure('signed-out', 'no session');
    switch (op) {
      case 'sign-out':
        sessions.end(token);
        return send(res, 200, {}, { 'Set-Cookie': cookie(req, '', 0) });
      case 'entries': {
        const path = pathOf(q);
        const entries = await io.entries(path);
        return send(res, 200, path === '/' ? entries.filter((e) => e.name.toLowerCase() !== DELETED) : entries);
      }
      case 'read': {
        const bytes = await io.readBytes(pathOf(q));
        // The content's own hash: a file the device already has is not sent again, and never wrongly taken for unchanged.
        const rev = digest(bytes).toString('hex');
        const headers = { 'Cache-Control': 'no-store', 'X-Rev': rev };
        if (q.get('rev') === rev) return void res.writeHead(204, headers).end();
        return void res.writeHead(200, { ...headers, 'Content-Type': 'application/octet-stream' }).end(bytes);
      }
      case 'write': {
        const path = pathOf(q);
        await io.write(path, (await bodyOf(req, MAX_FILE)).toString('utf8'));
        return send(res, 200, {});
      }
      case 'create': {
        const path = pathOf(q);
        await io.createBytes(path, await bodyOf(req, MAX_FILE));
        return send(res, 200, {});
      }
      case 'remove':
        await io.remove(pathOf(q));
        return send(res, 200, {});
      case 'move-folder':
        await io.moveFolder(pathOf(q), pathOf(q, 'to'));
        return send(res, 200, {});
      case 'remove-folder':
        await removeFolder(pathOf(q));
        return send(res, 200, {});
      default:
        throw new Refused(404, 'No such request.');
    }
  }

  /** The built app's files, answered as the site's host answers them: a folder's page, then a name without its .html. */
  async function asset(request: Request): Promise<Response> {
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      throw new Refused(400, 'Bad address.');
    }
    const at = (p: string) => resolve(appRoot, `.${p}`);
    const names = path.endsWith('/') ? [at(`${path}index.html`)] : [at(path), at(`${path}.html`)];
    for (const file of names) {
      if (!file.startsWith(appRoot + sep)) break;
      if (!(await stat(file).catch(() => null))?.isFile()) continue;
      return new Response(new Uint8Array(await readFile(file)), {
        headers: {
          'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
          // Built files are named by their content; everything else may change with the next build.
          'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        },
      });
    }
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }

  async function page(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Refused(405, 'Only GET.');
    const mode = req.headers['sec-fetch-mode'];
    const request = new Request(url, { headers: mode ? { 'Sec-Fetch-Mode': String(mode) } : {} });
    const answer = await route(request, { fetch: asset });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await answer.arrayBuffer()));
  }

  return createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const answer = async () => {
      const url = URL.canParse(req.url ?? '', 'http://localhost') ? new URL(req.url ?? '', 'http://localhost') : null;
      if (!url) throw new Refused(400, 'Bad address.');
      await (url.pathname.startsWith('/api/') ? api(req, res, url) : page(req, res, url));
    };
    answer().catch((e: unknown) => {
      if (res.headersSent) return void res.destroy();
      if (e instanceof Refused) return send(res, e.status, { message: e.message }, { Connection: 'close' });
      if (e instanceof StoreFailure) {
        // This computer's own folder names stay here: the device is told the path it asked for.
        const detail = e.detail.replaceAll(resolve(options.folder), '');
        return send(res, STATUS[e.kind], { kind: e.kind, detail }, { Connection: 'close' });
      }
      console.error(e);
      send(res, 500, { message: 'The server failed.' }, { Connection: 'close' });
    });
  });
}
