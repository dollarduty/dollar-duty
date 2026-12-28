// A build for other people always has a Dropbox app key in it: without one the site asks each visitor for a key, and
// the command line can't sign in. Checked on the site's and the command line's own build settings.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveConfig } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe.each(['vite.config.ts', 'vite.cli.config.ts'])('a build with %s', (file) => {
  let envDir: string;
  beforeEach(() => {
    envDir = mkdtempSync(join(tmpdir(), 'release-key-'));
    vi.stubEnv('VITE_DROPBOX_APP_KEY', undefined);
    vi.stubEnv('RELEASE', undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(envDir, { recursive: true });
  });
  const settings = () =>
    resolveConfig({ configFile: resolve(__dirname, '../..', file), envDir, logLevel: 'silent' }, 'build');

  it('stops when it is a release with no Dropbox app key', async () => {
    vi.stubEnv('RELEASE', '1');
    await expect(settings()).rejects.toThrow('VITE_DROPBOX_APP_KEY');
  });

  it('goes ahead when a release has the key', async () => {
    vi.stubEnv('RELEASE', '1');
    vi.stubEnv('VITE_DROPBOX_APP_KEY', 'made-up-key');
    expect((await settings()).env.VITE_DROPBOX_APP_KEY).toBe('made-up-key');
  });

  it('goes ahead without the key when it is not a release', async () => {
    expect((await settings()).env.VITE_DROPBOX_APP_KEY).toBeUndefined();
  });
});
