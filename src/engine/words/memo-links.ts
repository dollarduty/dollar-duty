// Links in transaction memos, as Toolkit for YNAB's Hyperlinks in the Memo Field does them
// (github.com/toolkit-for-ynab/toolkit-for-ynab/src/extension/features/accounts/link-in-memo/utils.js), adapted under MIT:
// only http(s) URLs become links, validated with URL and opened in a new tab with rel="noopener noreferrer".
// Unlike Toolkit, which turns a whole memo that starts with https:// into one link, this finds links anywhere in
// the memo and more than one in it. Bare domains without a scheme stay plain text; there is no Markdown.

export type MemoPart = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const URL_RUN = /\bhttps?:\/\/[^\s<>"']+/gi;
const TRAILING = '.,;:!?';
const CLOSERS: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Whether a trailing closing bracket has an opener of its own in the URL, as Wikipedia's .../Foo_(bar) does. */
function paired(url: string, closer: string): boolean {
  const opener = CLOSERS[closer];
  let depth = 0;
  for (const ch of url) {
    if (ch === opener) depth++;
    else if (ch === closer) {
      depth--;
      if (depth < 0) return false;
    }
  }
  return depth >= 0;
}

/** The link's href, or null when it is not an http(s) URL as the URL parser reads it. */
function safeHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Split a memo into plain text and http(s) links. Sentence punctuation and an unmatched closing bracket after a URL
 * are left as text, not part of the link.
 */
export function memoParts(memo: string): MemoPart[] {
  const parts: MemoPart[] = [];
  let last = 0;
  for (const match of memo.matchAll(URL_RUN)) {
    const start = match.index;
    let text = match[0];
    while (text.length) {
      const end = text.at(-1) ?? '';
      if (TRAILING.includes(end)) text = text.slice(0, -1);
      else if (end in CLOSERS && !paired(text, end)) text = text.slice(0, -1);
      else break;
    }
    const href = text ? safeHref(text) : null;
    if (!href) continue;
    if (start > last) parts.push({ kind: 'text', text: memo.slice(last, start) });
    parts.push({ kind: 'link', text, href });
    last = start + text.length;
  }
  if (last < memo.length) parts.push({ kind: 'text', text: memo.slice(last) });
  return parts;
}
