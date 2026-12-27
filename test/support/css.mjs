// Reading the stylesheet as data: rules in order, their nested context (@media/@layer), their
// declarations, and the custom properties those declarations define or read. Hand-written CSS with
// no nesting, so a small scanner is exact; the only subtlety is that values may hold `;` inside
// quotes or parentheses (`linear()`, `url()`), which the scanner skips.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const isSpace = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';

function skipComment(css, i) {
  const end = css.indexOf('*/', i + 2);
  return end === -1 ? css.length : end + 2;
}

function skipString(css, i) {
  const quote = css[i];
  for (let j = i + 1; j < css.length; j++) {
    if (css[j] === '\\') j++;
    else if (css[j] === quote) return j + 1;
  }
  return css.length;
}

/** Index of the `}` that closes the block whose `{` is at `open`. */
function matchBrace(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      i = skipComment(css, i) - 1;
    } else if (c === '"' || c === "'") {
      i = skipString(css, i) - 1;
    } else if (c === '{') {
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return css.length;
}

/** Splits a declaration block on its top-level `;`, ignoring those inside strings and parentheses. */
function splitTop(body, separator) {
  const parts = [];
  let start = 0;
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '/' && body[i + 1] === '*') {
      i = skipComment(body, i) - 1;
    } else if (c === '"' || c === "'") {
      i = skipString(body, i) - 1;
    } else if (c === '(') {
      depth++;
    } else if (c === ')') {
      depth--;
    } else if (depth === 0 && (separator === ';' ? c === ';' : c === ',')) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}

/** A rule's declarations as `{ prop, value }`, in source order. */
export function parseDeclarations(body) {
  return splitTop(body, ';')
    .map((part) => part.replace(/\/\*[\s\S]*?\*\//g, ' ').trim())
    .filter(Boolean)
    .map((part) => {
      const colon = part.indexOf(':');
      if (colon === -1) return { prop: part.trim(), value: '' };
      return { prop: part.slice(0, colon).trim(), value: part.slice(colon + 1).trim() };
    });
}

/** A selector list as its individual selectors, trimmed. */
export function parseSelectors(selector) {
  return splitTop(selector, ',')
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const GROUP_AT_RULES = /^@(media|supports|layer|container|scope)\b/i;

/**
 * Every rule in the sheet, in order, flattened with the at-rules it sits inside.
 * `kind` is 'style' (a selector and its declarations), 'keyframes' (an opaque body) or
 * 'layer-order' (the `@layer a, b;` statement that fixes precedence).
 */
export function parse(css) {
  const rules = [];
  const scan = (text, contexts) => {
    let i = 0;
    let preludeStart = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '/' && text[i + 1] === '*') {
        i = skipComment(text, i);
        continue;
      }
      if (c === '"' || c === "'") {
        i = skipString(text, i);
        continue;
      }
      if (c === ';') {
        const statement = text
          .slice(preludeStart, i)
          .replace(/\/\*[\s\S]*?\*\//g, ' ')
          .trim();
        if (/^@layer\b/i.test(statement)) {
          const names = statement
            .replace(/^@layer\s+/i, '')
            .split(',')
            .map((n) => n.trim())
            .filter(Boolean);
          rules.push({ kind: 'layer-order', prelude: statement, names, contexts: [...contexts] });
        }
        preludeStart = i + 1;
        i++;
        continue;
      }
      if (c === '{') {
        const close = matchBrace(text, i);
        const prelude = text
          .slice(preludeStart, i)
          .replace(/\/\*[\s\S]*?\*\//g, ' ')
          .trim();
        const body = text.slice(i + 1, close);
        if (GROUP_AT_RULES.test(prelude)) {
          const name = prelude.replace(/\s+/g, ' ');
          scan(body, [
            ...contexts,
            prelude.startsWith('@layer') && /^@layer\s*\{/.test(prelude) ? '@layer (anonymous)' : name,
          ]);
        } else if (/^@(keyframes|-webkit-keyframes|property|font-face|page|counter-style)\b/i.test(prelude)) {
          rules.push({
            kind: 'keyframes',
            prelude: prelude.replace(/\s+/g, ' '),
            body: body.replace(/\s+/g, ' ').trim(),
            contexts: [...contexts],
          });
        } else {
          rules.push({
            kind: 'style',
            selector: prelude.replace(/\s+/g, ' '),
            declarations: parseDeclarations(body),
            contexts: [...contexts],
          });
        }
        preludeStart = close + 1;
        i = close + 1;
        continue;
      }
      i++;
    }
  };
  scan(css, []);
  return rules;
}

/** The `@import` targets of a sheet, in order, ignoring remote ones. */
export function importsOf(css, fromDir) {
  return [...css.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g)]
    .map((m) => m[1])
    .filter((target) => !/^(https?:)?\/\//.test(target))
    .map((target) => resolve(fromDir, target));
}

/** The whole stylesheet, with `@import`s replaced by their contents in order: the phone's, or `sheet` under `root`. */
export function readStyles(root, sheet = 'src/styles.css') {
  const entry = join(root, sheet);
  const files = [];
  const seen = new Set();
  const read = (path, importer) => {
    if (seen.has(path)) return '';
    if (!existsSync(path))
      throw new Error(`stylesheet not found: ${path}${importer ? ` (imported by ${importer})` : ''}`);
    seen.add(path);
    const text = readFileSync(path, 'utf8');
    files.push(path);
    if (!/@import\b/.test(text)) return text;
    // Vite resolves @import in place; so does this, at the statement's own position.
    let out = '';
    let rest = text;
    for (;;) {
      const match = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*;/g.exec(rest);
      if (!match) break;
      out += rest.slice(0, match.index);
      if (!/^(https?:)?\/\//.test(match[1])) out += read(resolve(dirname(path), match[1]), path);
      rest = rest.slice(match.index + match[0].length);
    }
    return out + rest;
  };
  return { entry, files, css: read(entry) };
}

/** Custom properties defined in a block, as a map, in source order. */
export function definitions(rule) {
  const out = {};
  for (const { prop, value } of rule.declarations ?? []) if (prop.startsWith('--')) out[prop] = value;
  return out;
}

/** Substitutes `var()` in a value from a token map, following aliases; null if one cannot be resolved. */
export function resolveValue(value, tokens, seen = new Set()) {
  let failed = false;
  const out = value.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_match, name, fallback) => {
    const raw = tokens[name];
    if (raw !== undefined) {
      if (seen.has(name)) {
        failed = true;
        return '';
      }
      const next = resolveValue(raw, tokens, new Set([...seen, name]));
      if (next === null) failed = true;
      return next ?? '';
    }
    if (fallback !== undefined) return resolveValue(fallback.trim(), tokens, seen) ?? '';
    failed = true;
    return '';
  });
  return failed ? null : out.replace(/\s+/g, ' ').trim();
}

/** Resolves a whole token map. */
export function resolveTokens(tokens) {
  const out = {};
  for (const name of Object.keys(tokens)) out[name] = resolveValue(tokens[name], tokens);
  return out;
}

export const isWhitespace = isSpace;
