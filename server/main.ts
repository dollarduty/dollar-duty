// Starts the self-hosted server (server/server.ts) from the environment. docs/self-hosting.md says what each setting is.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBudgetServer } from './server';

function start() {
  const env = process.env;
  const need = (name: string) => {
    const value = env[name];
    if (!value) throw new Error(`Set ${name}. See docs/self-hosting.md.`);
    return value;
  };
  const folder = resolve(need('DOLLAR_DUTY_FOLDER'));
  // Not made here: a folder that isn't there is most likely a disk that isn't mounted, and an empty one would look like lost budgets.
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(`There is no folder at ${folder}.`);
  const password = env.DOLLAR_DUTY_PASSWORD_FILE
    ? readFileSync(env.DOLLAR_DUTY_PASSWORD_FILE, 'utf8').trim()
    : need('DOLLAR_DUTY_PASSWORD');
  const state = resolve(need('DOLLAR_DUTY_STATE'));
  if (`${state}/`.startsWith(`${folder}/`)) throw new Error('DOLLAR_DUTY_STATE must be outside DOLLAR_DUTY_FOLDER.');
  const host = env.HOST || '127.0.0.1';
  const port = Number(env.PORT || 8484);
  const server = createBudgetServer({
    folder,
    password,
    sessions: join(state, 'sessions.json'),
    app: fileURLToPath(new URL('./app', import.meta.url)),
  });
  server.listen(port, host, () =>
    console.log(`Dollar Duty is on http://${host}:${port}, with the budgets in ${folder}`),
  );
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.on(signal, () => {
      // A write under way finishes; idle connections don't hold the exit up.
      server.close(() => process.exit(0));
      server.closeIdleConnections();
    });
}

try {
  start();
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
