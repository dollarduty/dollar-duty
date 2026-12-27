// No function in src longer than 300 lines: one that long does several jobs, and is hard to change safely.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const LIMIT = 300;

/** Sketches, stories and made-up data aren't code the app runs. */
const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((f) => /\.tsx?$/.test(f) && !/\.stories\.|(^|\/)(stories|playground|fixtures)\//.test(f))
  .map((f) => `src/${f}`);

function longFunctions(file: string, source: string): [string, number][] {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: [string, number][] = [];
  const lineOf = (at: number) => parsed.getLineAndCharacterOfPosition(at).line;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      const lines = lineOf(node.end) - lineOf(node.getStart()) + 1;
      const named = node.name ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined);
      if (lines > LIMIT) found.push([`${file} ${named?.getText() ?? '(unnamed)'}`, lines]);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return found;
}

it('sees a function that is too long, and not one that fits', () => {
  const of = (lines: number) => longFunctions('a.ts', `const big = () => {\n${'  f();\n'.repeat(lines - 2)}};`);
  expect(of(LIMIT)).toEqual([]);
  expect(of(LIMIT + 1)).toEqual([['a.ts big', LIMIT + 1]]);
});

it('has no function over the limit', () => {
  expect(files.flatMap((f) => longFunctions(f, readFileSync(join(ROOT, f), 'utf8')))).toEqual([]);
});
