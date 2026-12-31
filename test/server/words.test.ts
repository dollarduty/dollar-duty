// The self-hosted build's words (build/server-words.ts): nothing a person reads there may say their budget is in Dropbox.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { isReworded, rewordSource, serverWordsFor } from '../../build/server-words';

const SRC = resolve(__dirname, '../../src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .map((name) => join(SRC, name))
  .filter((name) => isReworded(name) && !/\.stories\.tsx$|\/fixtures\//.test(name));

it('says where the budget is, as a sentence', () => {
  expect(serverWordsFor('Your budgets stay in Dropbox.')).toBe('Your budgets stay on your server.');
  expect(serverWordsFor('Dropbox signed this device out.')).toBe('Your server signed this device out.');
  expect(serverWordsFor('budgets in the YNAB folder of this Dropbox.')).toBe(
    'budgets in the YNAB folder on your server.',
  );
  expect(serverWordsFor('Dropbox')).toBe('Server');
});

it('leaves no text saying Dropbox, and every file the same but for its text', () => {
  const kinds = (source: string, file: string) => {
    const found: ts.SyntaxKind[] = [];
    const left: string[] = [];
    const visit = (node: ts.Node) => {
      found.push(node.kind);
      if (
        (ts.isStringLiteral(node) && !ts.isImportDeclaration(node.parent)) ||
        ts.isJsxText(node) ||
        ts.isTemplateLiteralToken(node)
      )
        if (node.text.includes('Dropbox')) left.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
    return { found, left };
  };
  const changed = files.filter((file) => readFileSync(file, 'utf8').includes('Dropbox'));
  expect(changed.length).toBeGreaterThan(20);
  for (const file of changed) {
    const source = readFileSync(file, 'utf8');
    const reworded = rewordSource(source, file);
    const after = kinds(reworded, file);
    expect(after.left, file).toEqual([]);
    expect(after.found, file).toEqual(kinds(source, file).found);
    expect(reworded.split('\n').length, file).toBe(source.split('\n').length);
  }
});
