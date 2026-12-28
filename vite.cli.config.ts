// The duty command line as one file for people (src/cli/main.ts and everything it reads): the npm package dollar-duty
// (npm/, `npx dollar-duty setup` in the home page's setup prompt), also served at dollarduty.org/cli/duty.mjs. Not minified, so a person or
// an assistant can read what it is about to run. Built after the site, into dist/cli, so the
// offline worker's precache (build/service-worker.ts) never holds it. Needs only Node: every package is bundled in.
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { releaseKey } from './build/release-key';

// The licenses of the projects some of its code is adapted from travel inside the file, wherever it is copied.
const notices = readFileSync(new URL('./public/third-party-notices.txt', import.meta.url), 'utf8').trim();

// The commands it prints name this version of the npm package (RUN in src/cli/setup.ts), so publish to npm before the
// site that serves the same file.
const { version } = JSON.parse(readFileSync(new URL('./npm/package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  publicDir: false,
  plugins: [releaseKey()],
  define: { __CLI_VERSION__: JSON.stringify(version) },
  build: {
    ssr: 'src/cli/main.ts',
    outDir: 'dist/cli',
    emptyOutDir: false,
    target: 'node18',
    minify: false,
    sourcemap: false,
    rollupOptions: {
      output: {
        entryFileNames: 'duty.mjs',
        format: 'es',
        inlineDynamicImports: true,
        banner: `#!/usr/bin/env node\n/*!\nDollar Duty, Copyright (C) 2026 Dollar Duty contributors. License: AGPL-3.0-or-later (https://www.gnu.org/licenses/agpl-3.0.html), without any warranty.\nSource: https://github.com/dollarduty/dollar-duty\n\n${notices}\n*/`,
      },
    },
  },
  ssr: { noExternal: true, target: 'node' },
});
