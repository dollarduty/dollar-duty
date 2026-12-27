// Checks a story's play() runs over every money figure on screen, phone or desktop. Stories only
// (test/architecture.test.ts).
import { expect } from 'storybook/test';

/** A sign at the start of a figure: "-₹374.30", "+$5.00", "(−1,234". Not the dash inside a date such as 2026-03. */
const SIGNED = /(^|[\s(])([-−+])\s?\p{Sc}?\s?\d/gu;

/**
 * Every signed figure under `root` reads with its sign on the left of its digits, as written, whatever the page's
 * direction. In a right-to-left page an amount that is not isolated from it draws "-₹374.30" as "₹374.30-" (UI-30).
 * Returns how many figures it measured, so a story can check it saw some.
 */
export async function expectSignsOnTheLeft(root: HTMLElement): Promise<number> {
  const misread: string[] = [];
  let measured = 0;
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const text = node.data;
    const parent = node.parentElement;
    // What is drawn, whether or not a screen reader is told it another way (a register row's figure is aria-hidden).
    if (!parent || parent.getClientRects().length === 0) continue;
    for (const m of text.matchAll(SIGNED)) {
      const sign = (m.index ?? 0) + m[1].length;
      const digit = (m.index ?? 0) + m[0].length - 1;
      const rect = (at: number) => {
        const range = root.ownerDocument.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        return range.getBoundingClientRect();
      };
      const s = rect(sign);
      const d = rect(digit);
      if (s.width === 0 || d.width === 0) continue;
      measured++;
      // On one line, the sign's left edge is left of the first digit's.
      if (Math.abs(s.top - d.top) < s.height / 2 && s.left > d.left)
        misread.push(`"${text.trim()}" draws its sign after its digits`);
    }
  }
  await expect(misread).toEqual([]);
  return measured;
}

/**
 * Every figure drawn to fit its column (kit/fit-text-box.tsx) shows digits and lies wholly inside that column and inside
 * whatever clips it: never cut to "$" or to part of a number, at any text size (UI-28). Returns how many it measured.
 */
export async function expectFiguresWhole(root: HTMLElement): Promise<number> {
  const cut: string[] = [];
  let measured = 0;
  for (const text of root.querySelectorAll<HTMLElement>('.fit-text')) {
    const box = text.parentElement;
    const column = box?.parentElement;
    if (!box || !column || text.getClientRects().length === 0) continue;
    measured++;
    const shown = text.textContent ?? '';
    const t = text.getBoundingClientRect();
    if (!/\d/.test(shown)) cut.push(`"${box.getAttribute('aria-label')}" shows "${shown}"`);
    // The figure against each box that holds it, up to the row: none may cut it.
    for (let el: HTMLElement | null = box; el && el !== root; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      const clips = el === column || el === box || getComputedStyle(el).overflowX !== 'visible';
      if (clips && (t.left < r.left - 0.5 || t.right > r.right + 0.5)) {
        cut.push(
          `"${box.getAttribute('aria-label')}" (${Math.round(t.width)}px) spills out of ${el.className || el.tagName} (${Math.round(r.width)}px)`,
        );
        break;
      }
      if (el.classList.contains('cat-row') || el.classList.contains('cat-group') || el.classList.contains('atb')) break;
    }
  }
  await expect(cut).toEqual([]);
  return measured;
}

/**
 * Every element matching `selector` (a column's label: "Budgeted", "Available") lies wholly inside whatever clips it,
 * so a column is never named by a cut word such as "ʒeted" at the largest text sizes. Returns how many it measured.
 */
export async function expectLabelsWhole(root: HTMLElement, selector: string): Promise<number> {
  const cut: string[] = [];
  let measured = 0;
  for (const label of root.querySelectorAll<HTMLElement>(selector)) {
    if (label.getClientRects().length === 0) continue;
    measured++;
    const t = label.getBoundingClientRect();
    for (let el = label.parentElement; el && el !== root.ownerDocument.body; el = el.parentElement) {
      if (getComputedStyle(el).overflowX === 'visible') continue;
      const r = el.getBoundingClientRect();
      if (t.left < r.left - 0.5 || t.right > r.right + 0.5) {
        cut.push(
          `"${label.textContent}" (${Math.round(t.width)}px) is cut by ${el.className || el.tagName} (${Math.round(r.width)}px)`,
        );
        break;
      }
    }
  }
  await expect(cut).toEqual([]);
  return measured;
}

/** A budget figure cut on purpose: a plain one marked, faded and whole in its tooltip; a pill's with its "…". */
function cutOnPurpose(figure: HTMLElement): boolean {
  const style = getComputedStyle(figure);
  if (figure.parentElement?.classList.contains('dd-avail')) return style.textOverflow === 'ellipsis';
  const mask = style.maskImage || style.getPropertyValue('-webkit-mask-image');
  return figure.hasAttribute('data-cut') && /gradient/.test(mask) && figure.title === figure.textContent;
}

/**
 * The desktop's figures: every amount drawn (`.money`) lies wholly inside each box that clips it, up to
 * the page, across the width: none is cut, ellipsised or pushed past a sideways scroll. Rows below the fold are
 * scrolled to, not cut, so only the width is measured. Returns how many it measured.
 */
export async function expectDesktopFiguresWhole(root: HTMLElement): Promise<number> {
  const cut: string[] = [];
  let measured = 0;
  // The figures share their ancestors (a dense budget has thousands of figures in a few dozen rows of boxes): each
  // box's overflow and edges are read once.
  const boxes = new Map<Element, { overflow: string; scrolls: boolean; ellipsis: boolean; rtl: boolean; r: DOMRect }>();
  const box = (el: Element) => {
    let b = boxes.get(el);
    if (!b) {
      const style = getComputedStyle(el);
      const overflow = style.overflowX;
      b = {
        overflow,
        scrolls: (overflow === 'auto' || overflow === 'scroll') && el.scrollWidth > el.clientWidth,
        ellipsis: style.textOverflow === 'ellipsis',
        rtl: style.direction === 'rtl',
        r: el.getBoundingClientRect(),
      };
      boxes.set(el, b);
    }
    return b;
  };
  for (const figure of root.querySelectorAll<HTMLElement>('.money')) {
    if (figure.getClientRects().length === 0) continue;
    measured++;
    const t = figure.getBoundingClientRect();
    // A figure wider than its budget column is cut on purpose (budget/cut-figure.ts), and says so: a plain figure fades
    // out at the column's end, where every whole figure ends, with its full amount as its tooltip (budget.css
    // .money[data-cut]); a pill's keeps its "…". Any other figure cut inside itself is a fault, as is a plain cut figure
    // without its fade or its full amount. Over by a pixel or less is whole, as cut-figure.ts' isCut reads it: scrollWidth
    // is rounded to a whole pixel.
    if (
      figure.scrollWidth > figure.clientWidth + 1 &&
      getComputedStyle(figure).overflowX !== 'visible' &&
      !cutOnPurpose(figure)
    )
      cut.push(`"${figure.textContent}" is cut inside itself`);
    for (let el = figure.parentElement; el && el !== root.ownerDocument.documentElement; el = el.parentElement) {
      const { overflow, scrolls, ellipsis, rtl, r } = box(el);
      if (overflow === 'visible') continue;
      // A container that scrolls sideways keeps a figure past its edge whole: it is scrolled to, not cut. What holds the
      // scroller clips only the scroller's own box, so the walk ends there.
      if (scrolls) break;
      // A figure drawn as one unbroken piece (inline-block) in a line that trims with "…" is hidden whole where it meets
      // the line's end edge (CSS Overflow 3: atomic inline boxes are hidden entirely for the ellipsis), never cut.
      const atomic = getComputedStyle(figure).display === 'inline-block' && figure.parentElement === el;
      // A figure wholly above or below the box is clipped away whole, never cut: the bar caption wraps a piece it has no
      // room for onto a second line it clips (budget.css .dd-bar-caption).
      if (t.top >= r.bottom - 0.5 || t.bottom <= r.top + 0.5) break;
      if (
        ellipsis &&
        atomic &&
        (rtl ? t.left < r.left - 0.5 && t.right <= r.right + 0.5 : t.right > r.right + 0.5 && t.left >= r.left - 0.5)
      )
        break;
      if (t.left < r.left - 0.5 || t.right > r.right + 0.5) {
        cut.push(
          `"${figure.textContent}" (${Math.round(t.left)}–${Math.round(t.right)}px) spills out of ${el.className || el.tagName} (${Math.round(r.left)}–${Math.round(r.right)}px)`,
        );
        break;
      }
    }
  }
  if (cut.length > 0) throw new Error(`figures cut:\n${cut.join('\n')}`);
  return measured;
}
