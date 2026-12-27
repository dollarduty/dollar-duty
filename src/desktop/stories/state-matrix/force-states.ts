// Draws a control in a state it isn't really in (hovered, pressed, focused, open, current) from the app's own CSS,
// not a copy of it. Every rule whose selector names a state (`:hover`, `[data-hovered]`, `[data-open]`…) gets a twin
// just after it with that state written as a class (`.sm-hover`), in the same @media or @layer, so a cell that adds
// the class to its control is drawn exactly as the real rule draws it, with the same specificity and order.
// Storybook's pseudo-states addon does the same; this is the few lines of it the state matrix needs.

export type ForcedState = 'hover' | 'pressed' | 'focus' | 'open' | 'current';

/** The selectors, as the browser writes them back (attribute values in double quotes), that mean each state. */
const TOKENS: Record<ForcedState, RegExp> = {
  hover: /:hover\b|\[data-hovered\]/g,
  pressed: /:active\b|\[data-pressed\]/g,
  focus: /:focus-visible\b|\[data-focus-visible\]|\[data-focused\]/g,
  open: /\[data-open\]|\[aria-expanded="true"\]/g,
  current: /\[aria-current="page"\]|\[aria-pressed="true"\]|\[data-selected\]|\[data-on\]/g,
};

export const FORCED_STATES = Object.keys(TOKENS) as ForcedState[];

/** Splits a selector list at its top-level commas only, so `:is(a, b)` and `:not(x, y)` stay whole. */
function splitList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(list.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts;
}

/** The selector list with each state written as its class, or null when it names no state. */
export function forcedSelector(selector: string): string | null {
  const out: string[] = [];
  for (const part of splitList(selector)) {
    for (const state of FORCED_STATES) {
      const re = TOKENS[state];
      re.lastIndex = 0;
      if (re.test(part)) out.push(part.replace(re, `.sm-${state}`));
    }
  }
  return out.length ? [...new Set(out)].join(', ') : null;
}

const done = new WeakSet<CSSStyleSheet>();

function twinRules(list: CSSRuleList, insert: (text: string, at: number) => void): void {
  // From the end, so inserting a twin after a rule never moves the rules still to visit.
  for (let i = list.length - 1; i >= 0; i--) {
    const rule = list[i];
    if (rule instanceof CSSStyleRule) {
      const sel = forcedSelector(rule.selectorText);
      if (sel) {
        try {
          insert(`${sel} { ${rule.style.cssText} }`, i + 1);
        } catch {
          // A selector this browser won't take back (a vendor prefix): that state just isn't forced.
        }
      }
    } else if (rule instanceof CSSGroupingRule) {
      const group = rule;
      twinRules(group.cssRules, (text, at) => group.insertRule(text, at));
    }
  }
}

/** Twins every state rule in every stylesheet on the page not twinned yet (a hot reload brings a new sheet). */
export function forceStates(): void {
  for (const sheet of Array.from(document.styleSheets)) {
    if (done.has(sheet)) continue;
    done.add(sheet);
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another origin's sheet (a web font): it holds no state rules of ours
    }
    twinRules(rules, (text, at) => sheet.insertRule(text, at));
  }
}
