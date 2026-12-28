// The network behind a proxy, as in an assistant's sandbox or an office. Node's fetch goes by HTTPS_PROXY only when it was
// started with NODE_USE_ENV_PROXY=1 (Node 22.21 and later, 24.5 and later), so the command line starts itself again with it.
import { spawn } from 'node:child_process';

type Vars = Readonly<Record<string, string | undefined>>;

const proxyOf = (env: Vars) => env.https_proxy || env.HTTPS_PROXY || '';

/** Whether this Node can take its proxy from the environment. */
const canUseProxy = () => process.allowedNodeEnvironmentFlags.has('--use-env-proxy');

/**
 * Whether to start again for the proxy the environment names. Not when the person has set NODE_USE_ENV_PROXY themselves,
 * nor for a kind of proxy Node can't use (socks), which would stop it from starting at all.
 */
export function needsProxyRestart(env: Vars = process.env, able = canUseProxy()): boolean {
  return able && env.NODE_USE_ENV_PROXY === undefined && /^https?:\/\//i.test(proxyOf(env));
}

/** Runs this same command again with the proxy in use, and ends as it ends. */
export function restartWithProxy(): void {
  const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  // Stopping this one stops the one doing the work.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => child.kill(signal));
  child.on('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}

/** What to say after a failed connection when a proxy is named but not in use; '' otherwise. */
export function proxyHint(env: Vars = process.env): string {
  return proxyOf(env) && env.NODE_USE_ENV_PROXY !== '1'
    ? ` HTTPS_PROXY is set, but Node ${process.versions.node} isn’t using it: run this with NODE_USE_ENV_PROXY=1, which needs Node 22.21 or newer (on Node 24, 24.5 or newer).`
    : '';
}
