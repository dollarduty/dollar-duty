// The desktop draws only its own components (src/desktop/kit). Nothing imports Actual's component
// library, no config resolves it, and the vendored copy is gone, so its look can't creep back in beside the kit's.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';

const ROOT = new URL('../..', import.meta.url).pathname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : /\.(tsx?|mjs|json|css)$/.test(name) ? [path] : [];
  });
}

test('no source file or config reaches @actual-app/components', () => {
  const sources = [...files(join(ROOT, 'src')), ...files(join(ROOT, '.storybook')), ...files(join(ROOT, '.storybook-desktop')), join(ROOT, 'vite.config.ts'), join(ROOT, 'tsconfig.json')];
  const reaching = sources.filter((f) => readFileSync(f, 'utf8').includes('@actual-app/')).map((f) => relative(ROOT, f));
  expect(reaching).toEqual([]);
});

test('the vendored copy of Actual’s components is gone', () => {
  expect(existsSync(join(ROOT, 'src/desktop/actual'))).toBe(false);
});
