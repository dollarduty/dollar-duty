// The self-hosted build's words. The app says "Dropbox" wherever it names the place budgets are kept, and in that build
// the place is the person's own server: this rewrites the text on the screen as the build reads each file, and nothing
// else (no identifier, import or regular expression). The site's build is never touched. test/server/words.test.ts reads
// every sentence it leaves.
import ts from 'typescript';
import type { Plugin } from 'vite';

/** Sentences whose sense, not only whose name, is Dropbox's. */
const SENTENCES: readonly [string, string][] = [
  [
    'Dropbox keeps deleted files for a while: you can restore the folder from dropbox.com.',
    'The server moves the folder to .dollar-duty-deleted, where it stays until someone deletes it there.',
  ],
  ['Dropbox full', 'Server full'],
  ['Can’t Reach Dropbox', 'Can’t Reach the Server'],
  ['Sign Out of Dropbox', 'Sign Out'],
  ['Sign out of Dropbox', 'Sign out'],
  ['sign in to Dropbox', 'sign in'],
];

/** `text` as the self-hosted app says it. `whole` when it is all of a label or sentence, so its first word starts one. */
export function serverWordsFor(text: string, whole = true): string {
  let said = text;
  for (const [from, to] of SENTENCES) said = said.replace(from, to);
  said = said.replace(/\bconnect(\s+)Dropbox there\b/g, 'sign in$1there');
  if (/^\s*Dropbox\s*$/.test(said)) return said.replace('Dropbox', 'Server');
  said = said
    .replace(/\bof (?:this|your|their) Dropbox\b/g, 'on your server')
    // A line may break after "in": the break stays, so the file keeps its lines.
    .replace(
      /\b([Ii])n(\s+)(?:(?:this|your|their) )?Dropbox\b/g,
      (_, i, gap) => `${i === 'I' ? 'O' : 'o'}n${gap}your server`,
    )
    .replace(/\bYour Dropbox\b/g, 'Your server')
    .replace(/\b(?:this|your|their) Dropbox\b/g, 'your server')
    .replace(/([.:?!]\s+)Dropbox\b/g, '$1Your server');
  if (whole) said = said.replace(/^Dropbox\b/, 'Your server');
  return said.replace(/\bDropbox\b/g, 'your server');
}

/** The source with its on-screen text reworded. */
export function rewordSource(source: string, file = 'source.tsx'): string {
  if (!source.includes('Dropbox')) return source;
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edits: { from: number; to: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (ts.isJsxText(node)) {
      const text = node.getFullText();
      edits.push({ from: node.getFullStart(), to: node.getEnd(), text: serverWordsFor(text, false) });
    } else if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      // The quotes stay; only a text's own start can start a sentence, not what follows a ${…}.
      const starts = !ts.isTemplateMiddle(node) && !ts.isTemplateTail(node);
      const raw = node.getText();
      edits.push({
        from: node.getStart() + 1,
        to: node.getEnd(),
        text: serverWordsFor(raw.slice(1, -1), starts) + raw.slice(-1),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  let out = source;
  for (const e of edits.reverse()) out = out.slice(0, e.from) + e.text + out.slice(e.to);
  return out;
}

/** The files whose text a person reads in the app: not the site's own pages, nor the command line's guide. */
export const isReworded = (id: string) =>
  /\/src\/(?:ui|desktop|engine)\/.*\.tsx?$/.test(id) && !/\/src\/(?:ui\/landing|engine\/agent)\//.test(id);

export function serverWords(on = process.env.VITE_SELF_HOST === '1'): Plugin {
  return {
    name: 'server-words',
    enforce: 'pre',
    transform: (code, id) => {
      const [file] = id.replaceAll('\\', '/').split('?');
      return on && isReworded(file) && code.includes('Dropbox') ? { code: rewordSource(code, file), map: null } : null;
    },
  };
}
