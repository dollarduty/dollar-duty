// The two YNABs have one name each, wherever a person reads it: YNAB4 and nYNAB. Comments are ours and free. The version
// YNAB4 writes in a device's file ("Desktop version: YNAB 4 v4.3.857") is its own spelling, and stays.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { expect, it } from 'vitest';

const OLD = /YNAB 4(?! v4)|\bnew YNAB\b(?!, the web)/i;
/** The files as they stand: new ones not yet committed too, and none that is gone. */
const list = (...globs: string[]) =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', ...globs], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter((f) => existsSync(f));

/** The words of a source file: its strings, templates and JSX text, without comments. */
function wordsOf(file: string): string[] {
  const src = ts.createSourceFile(
    file,
    readFileSync(file, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const words: string[] = [];
  const walk = (node: ts.Node) => {
    if (
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddleOrTemplateTail(node) ||
      ts.isJsxText(node)
    )
      words.push(node.text);
    ts.forEachChild(node, walk);
  };
  walk(src);
  return words;
}

it('names YNAB4 and nYNAB one way in everything the app says', () => {
  // Playgrounds and stories never ship.
  const files = list('src/**/*.ts', 'src/**/*.tsx').filter((f) => !/stories|playground|\.d\.ts$/.test(f));
  expect(files.length).toBeGreaterThan(200);
  const old = files.flatMap((f) =>
    wordsOf(f)
      .filter((w) => OLD.test(w))
      .map((w) => `${f}: ${w.trim().slice(0, 80)}`),
  );
  expect(old).toEqual([]);
});

it('names them the same way on the pages beside the app', () => {
  const old = list('*.html', '*.webmanifest', 'npm/README.md').flatMap((f) =>
    OLD.test(readFileSync(f, 'utf8').replace(/<!--[\s\S]*?-->/g, '')) ? [f] : [],
  );
  expect(old).toEqual([]);
});
