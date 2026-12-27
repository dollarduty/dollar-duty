// What a comment, a message or a page tells someone to run or read must be in this repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const SCRIPTS = Object.keys(
  (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: object }).scripts,
);

/** What `text` names that is not here: an npm script, a file by its path from the root, or a page in capitals (TODO.md). */
function missing(text: string): string[] {
  const scripts = [...text.matchAll(/npm run ([a-z][\w-]*(?::[\w-]+)*)/g)]
    .filter(([, name]) => !SCRIPTS.includes(name))
    .map(([said]) => said);
  const files = [
    ...text.matchAll(
      /(?<![\w/.@~-])(?:src|test|harness|build|tools|docs|plugins|worker|service-worker|brand|scripts)\/[\w./-]+\.(?:tsx?|m?js|md|css|sh|py)\b/g,
    ),
    ...text.matchAll(/(?<![\w/.-])[A-Z]{4,}\.md\b/g),
  ].map(([path]) => path);
  const folders = [...text.matchAll(/(?<![\w/.@~-])tools\/[a-z]+/g)].map(([path]) => path);
  return [...new Set([...scripts, ...[...files, ...folders].filter((path) => !existsSync(join(ROOT, path)))])];
}

it('sees a script, a file and a page that are not here, and none that are', () => {
  expect(missing(`npm run ${'nothing'}`)).toEqual(['npm run nothing']);
  expect(missing(`see src/${'gone'}.ts, ${'NOWHERE'}.md and tools/${'lost'}`)).toEqual([
    'src/gone.ts',
    'NOWHERE.md',
    'tools/lost',
  ]);
  expect(missing('npm run dev, src/main.tsx, README.md, tools/theme, and github.com/a/b/src/far.ts')).toEqual([]);
});

it('names no script or file that is not in the repository', () => {
  const listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split(
    '\n',
  );
  const read = listed.filter(
    (f) =>
      f !== 'test/named-things.test.ts' &&
      /\.(tsx?|m?js|css|html|md|jsonc|ya?ml)$/.test(f) &&
      existsSync(join(ROOT, f)),
  );
  expect(read.length).toBeGreaterThan(1000);
  // COVERAGE.md is beside the goldens and is named by that alone; SKILL.md is what setup writes on the person's computer.
  const found = read.flatMap((f) =>
    missing(readFileSync(join(ROOT, f), 'utf8'))
      .filter((name) => !['COVERAGE.md', 'SKILL.md'].includes(name))
      .map((name) => `${f}: ${name}`),
  );
  expect(found).toEqual([]);
});
