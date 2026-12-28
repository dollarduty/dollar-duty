import type { Plugin } from 'vite';

/**
 * Stops a build meant for other people (RELEASE=1) that has no Dropbox app key built in: nobody could sign in with it.
 * Any other build may go without one, and asks for a key instead.
 */
export function releaseKey(release = Boolean(process.env.RELEASE)): Plugin {
  return {
    name: 'release-key',
    apply: 'build',
    configResolved(config) {
      if (release && !config.env.VITE_DROPBOX_APP_KEY)
        throw new Error('A release build needs VITE_DROPBOX_APP_KEY, in .env.local or the environment.');
    },
  };
}
