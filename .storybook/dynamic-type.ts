// Dynamic Type for Chromium. In Safari a rule's `font: -apple-system-body` (and -headline, -footnote, …) follows the
// phone's text size; Chromium drops the keyword and keeps the px fallback before it (tokens.css explains the pairs).
// So the ladder scales exactly the rules that carry a keyword, by the ratio Safari would, and leaves fixed text fixed.
// Approximate on purpose: the line height still comes from the fallback, and the iOS parts inside shadow roots
// (nav-stack.ts) keep their size.
const sources = import.meta.glob<string>('../src/styles/**/*.css', { query: '?raw', import: 'default', eager: true });

/** Body text sizes from iOS's Dynamic Type table, xSmall to AX5, as a share of Large (17 pt, the default). */
export const TYPE_SIZES = [
  { value: '0.82', title: 'xSmall 82%' },
  { value: '0.88', title: 'Small 88%' },
  { value: '0.94', title: 'Medium 94%' },
  { value: '1', title: 'Large 100% (default)' },
  { value: '1.12', title: 'xLarge 112%' },
  { value: '1.24', title: 'xxLarge 124%' },
  { value: '1.35', title: 'xxxLarge 135%' },
  { value: '1.65', title: 'AX1 165%' },
  { value: '1.94', title: 'AX2 194%' },
  { value: '2.35', title: 'AX3 235%' },
  { value: '2.76', title: 'AX4 276%' },
  { value: '3.1', title: 'AX5 310%' },
];

/** Splits a selector list on its top-level commas (a comma inside :is() or :not() stays). */
function parts(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(selector.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(selector.slice(from).trim());
  return out.filter(Boolean);
}

/** Only while the ladder is on (`data-sb-type` on <html>), so the default size is the app's own CSS untouched. */
const scoped = (part: string) =>
  part.startsWith(':root') ? part.replace(':root', ':root[data-sb-type]') : `:root[data-sb-type] ${part}`;

/** tokens.css's text ramp, so a rule that writes var(--ios-text-body) scales from 17px as one that writes 17px does. */
const TEXT: Record<string, string> = Object.fromEntries(
  Object.values(sources).flatMap((css) =>
    Array.from(css.matchAll(/(--ios-text-[a-z0-9-]+):\s*([\d.]+px)/g), (m) => [m[1], m[2]]),
  ),
);

/** One rule per keyword-carrying rule: its fallback size times --sb-type-scale. */
export function dynamicTypeCss(): string {
  const out: string[] = [];
  for (const css of Object.values(sources)) {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of text.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) {
      if (!/font:\s*-apple-system-/.test(body)) continue;
      const size = body
        .replace(/var\((--ios-text-[a-z0-9-]+)\)/g, (_, name: string) => TEXT[name] ?? _)
        .match(/font:[^;]*?(\d+(?:\.\d+)?)px/)?.[1];
      if (!size) continue;
      out.push(
        `${parts(selector).map(scoped).join(', ')} { font-size: calc(${size}px * var(--sb-type-scale)) !important; }`,
      );
    }
  }
  return out.join('\n');
}
