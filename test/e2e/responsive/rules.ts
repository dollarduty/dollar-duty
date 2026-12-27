// What "usable" means for the phone view, as checks a machine can make on whatever is on screen. `audit` runs in the
// page (page.evaluate), so it is self-contained: no imports, no closures over this module.
//
//   overflow     nothing sticks out past the screen's sides, and the page itself never scrolls sideways
//   target       every control a finger can reach is at least 44×44 pt (Apple's minimum), counting a ::before or
//                ::after that widens where it takes a tap
//   covered      a control in the fixed chrome is what a tap at its centre lands on
//   scroll-end   a list's last control can be scrolled to where a tap reaches it, and its end clears the home indicator
//   safe-area    no control or text sits in the notch's or Dynamic Island's band, and no control in the home indicator's
//                swipe zone: the bottom 60% of the bottom inset. iOS 26's own floating tab bar sits inside the rest of it.
//   money-cut    no money figure is clipped mid-digit (a fade with the whole figure in a title is allowed)
//   money-bidi   every money figure is bidi-isolated, left to right

import type { Insets } from './devices';

export type Violation = { rule: string; what: string; detail: string };

export async function audit(insets: Insets): Promise<Violation[]> {
  const out: Violation[] = [];
  const W = innerWidth;
  const H = innerHeight;

  const parentOf = (n: Node): Element | null => {
    if (n.parentElement) return n.parentElement;
    const root = n.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const ancestors = (el: Element) => {
    const list: Element[] = [];
    for (let a = parentOf(el); a; a = parentOf(a)) list.push(a);
    return list;
  };
  const contains = (outer: Element, inner: Element | null) => {
    for (let n: Element | null = inner; n; n = parentOf(n)) if (n === outer) return true;
    return false;
  };
  const all: Element[] = [];
  const walk = (root: ParentNode) => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      all.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);

  const hiddenCache = new Map<Element, boolean>();
  const hidden = (el: Element): boolean => {
    const cached = hiddenCache.get(el);
    if (cached !== undefined) return cached;
    let h = el.hasAttribute('inert') || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden');
    if (!h) {
      const s = getComputedStyle(el);
      h = s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0';
    }
    if (!h) {
      const p = parentOf(el);
      h = p ? hidden(p) : false;
    }
    hiddenCache.set(el, h);
    return h;
  };
  const clips = (a: Element) => {
    if (a === document.documentElement || a === document.body) return false;
    const st = getComputedStyle(a);
    return st.overflowX !== 'visible' || st.overflowY !== 'visible';
  };
  const shown = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || hidden(el)) return false;
    // What is left of it once every clipping box around it has cut it: a swipe action tucked behind its row is none.
    let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
    for (const a of ancestors(el)) {
      if (!clips(a)) continue;
      const ar = a.getBoundingClientRect();
      [left, top, right, bottom] = [
        Math.max(left, ar.left),
        Math.max(top, ar.top),
        Math.min(right, ar.right),
        Math.min(bottom, ar.bottom),
      ];
    }
    if (right - left < 1 || bottom - top < 1) return false;
    // Wholly off to a side is another page of a navigation stack or the pager, not on screen.
    return r.right > 1 && r.left < W - 1 && r.bottom > 1 && r.top < H - 1;
  };
  const name = (el: Element) => {
    const label = el.getAttribute('aria-label') ?? (el as HTMLElement).innerText ?? el.textContent ?? '';
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
    return `${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''} "${label.replace(/\s+/g, ' ').trim().slice(0, 32)}"`;
  };
  const scrollsY = (el: Element) => {
    const s = getComputedStyle(el);
    return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1;
  };
  /** Inside something that scrolls up and down: it can be moved out from under a bar, so it is judged at its scroll's end. */
  const inScroller = (el: Element) =>
    ancestors(el).some(scrollsY) || (document.scrollingElement?.scrollHeight ?? 0) > H + 1;
  const deepHit = (x: number, y: number): Element | null => {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  };
  const lands = (el: Element) => {
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 0), W - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), H - 1);
    const hit = deepHit(x, y);
    return {
      ok: contains(el, hit) || (hit !== null && contains(hit, el) && getComputedStyle(el).pointerEvents === 'none'),
      hit,
    };
  };
  const ownText = (el: Element) =>
    Array.from(el.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent ?? '')
      .join('')
      .trim();

  const CONTROL =
    'button, [role="button"], [role="menuitem"], [role="menuitemradio"], [role="option"], [role="tab"], [role="switch"], a[href], summary, input:not([type="hidden"]), select, textarea';
  // While a sheet, menu, popover or the keypad is up, it is what a finger is meant to use: only it is judged. A layer in
  // a component's shadow root holds the component's slotted content, so the component is the layer.
  const layers = all
    .filter((el) => el.matches('[role="dialog"], [role="alertdialog"], dialog[open], [aria-modal="true"]') && shown(el))
    .map((el) => {
      const root = el.getRootNode();
      return root instanceof ShadowRoot ? root.host : el;
    });
  const inLayer = (el: Element) => !layers.length || layers.some((l) => contains(l, el));
  const controls = all.filter(
    (el) => el.matches(CONTROL) && shown(el) && inLayer(el) && getComputedStyle(el).pointerEvents !== 'none',
  );
  // A control inside another (a row that is a button holding a button) counts once, as the inner one.
  const leafControls = controls.filter((el) => !controls.some((o) => o !== el && contains(el, o)));
  const texts = all.filter((el) => ownText(el) && shown(el) && inLayer(el));

  // overflow
  const page = document.scrollingElement;
  if (page && page.scrollWidth > W + 1)
    out.push({ rule: 'overflow', what: 'the page', detail: `scrolls sideways: ${page.scrollWidth} wide in ${W}` });
  const clipsX = (a: Element) =>
    a !== document.documentElement && a !== document.body && !/visible/.test(getComputedStyle(a).overflowX);
  const sticking: Element[] = [];
  for (const el of all) {
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const crosses = (r.left < -1 && r.right > 1) || (r.right > W + 1 && r.left < W - 1);
    if (!crosses || ancestors(el).some(clipsX)) continue;
    if (getComputedStyle(el).position === 'fixed' && r.width >= W) continue; // a full-bleed backdrop
    if (sticking.some((s) => contains(s, el))) continue;
    sticking.push(el);
    out.push({
      rule: 'overflow',
      what: name(el),
      detail: `spans ${Math.round(r.left)}…${Math.round(r.right)} in a ${W} screen`,
    });
  }

  /** The box a tap lands in: the element's, or wider where a positioned ::before or ::after stretches past it. */
  const hitBox = (el: Element) => {
    const r = el.getBoundingClientRect();
    let { width, height } = r;
    for (const pseudo of ['::before', '::after']) {
      const s = getComputedStyle(el, pseudo);
      if (s.content === 'none' || s.content === 'normal' || s.position !== 'absolute' || s.pointerEvents === 'none')
        continue;
      const px = (v: string) => (v.endsWith('px') ? Number.parseFloat(v) : 0);
      width = Math.max(width, r.width - px(s.left) - px(s.right));
      height = Math.max(height, r.height - px(s.top) - px(s.bottom));
    }
    return { width, height };
  };

  // target and covered
  for (const el of leafControls) {
    const r = hitBox(el);
    // A link inside running text is sized by its line, as iOS's own are.
    if (el.matches('a') && parentOf(el)?.matches('p, li, span')) continue;
    // A switch is drawn at iOS's 51×31; its whole row takes the tap, as in Settings.
    const row = el.matches('input[type="checkbox"], [role="switch"]') ? el.closest('label, .ios-row') : null;
    if (row && row.getBoundingClientRect().height >= 43.5) continue;
    if (r.width < 43.5 || r.height < 43.5)
      out.push({ rule: 'target', what: name(el), detail: `${Math.round(r.width)}×${Math.round(r.height)}` });
    if (!inScroller(el)) {
      const { ok, hit } = lands(el);
      if (!ok)
        out.push({
          rule: 'covered',
          what: name(el),
          detail: `a tap at its centre lands on ${hit ? name(hit) : 'nothing'}`,
        });
    }
  }

  // safe-area
  for (const el of [...leafControls, ...texts]) {
    const r = el.getBoundingClientRect();
    const sides: string[] = [];
    if (insets.left && r.left < insets.left - 0.5) sides.push(`left (${Math.round(r.left)} < ${insets.left})`);
    if (insets.right && r.right > W - insets.right + 0.5)
      sides.push(`right (${Math.round(W - r.right)} from the edge < ${insets.right})`);
    if (!inScroller(el)) {
      if (insets.top && r.top < insets.top - 0.5) sides.push(`top (${Math.round(r.top)} < ${insets.top})`);
      const swipe = Math.round(insets.bottom * 0.6);
      if (swipe && el.matches(CONTROL) && r.bottom > H - swipe + 0.5)
        sides.push(`bottom (${Math.round(H - r.bottom)} from the edge < ${swipe})`);
    }
    if (sides.length) out.push({ rule: 'safe-area', what: name(el), detail: `in the ${sides.join(', ')} band` });
  }

  // money-cut and money-bidi
  const FIGURE = /^[-−+(]?\s?\$\s?\d[\d,]*(\.\d+)?\)?$/;
  for (const el of texts) {
    const text = ((el as HTMLElement).innerText ?? '').trim();
    if (!FIGURE.test(text)) continue;
    const r = el.getBoundingClientRect();
    const chain = [el, ...ancestors(el).slice(0, 5)];
    const titled = chain.some(
      (a) => /\d/.test(a.getAttribute('title') ?? '') || /\d/.test(a.getAttribute('aria-label') ?? ''),
    );
    const cut = chain.find((a) => {
      if (!clipsX(a)) return false;
      const ar = a.getBoundingClientRect();
      return a.scrollWidth > a.clientWidth + 1 || r.right > ar.right + 0.5 || r.left < ar.left - 0.5;
    });
    if (cut && !titled) out.push({ rule: 'money-cut', what: name(el), detail: `clipped by ${name(cut)}` });
    const isolated = chain.slice(0, 2).some((a) => {
      const s = getComputedStyle(a);
      return /isolate|plaintext/.test(s.unicodeBidi) && s.direction === 'ltr';
    });
    if (!isolated) out.push({ rule: 'money-bidi', what: name(el), detail: 'not bidi-isolated left to right' });
  }

  // scroll-end: each list, scrolled to its end, shows its last control where a tap reaches it.
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const scrollers = all.filter((el) => scrollsY(el) && shown(el) && inLayer(el));
  for (const s of scrollers) {
    const before = s.scrollTop;
    s.scrollTop = s.scrollHeight;
    await frame();
    await new Promise((r) => setTimeout(r, 120));
    const inside = all.filter((el) => el.matches(CONTROL) && contains(s, el) && shown(el));
    const last = inside.filter((el) => !inside.some((o) => o !== el && contains(el, o))).pop();
    if (last) {
      const r = last.getBoundingClientRect();
      let { ok, hit } = lands(last);
      // At its very end a short list can carry its last row up under the bars at its top; that is fine as long as the
      // row can be brought to where a tap reaches it. What fails is a row no scroll can uncover.
      if (!ok) {
        last.scrollIntoView({ block: 'center' });
        await frame();
        ({ ok, hit } = lands(last));
      }
      if (!ok)
        out.push({
          rule: 'scroll-end',
          what: name(last),
          detail: `last in ${name(s)}; a tap lands on ${hit ? name(hit) : 'nothing'}`,
        });
      else if (insets.bottom && r.bottom > H - insets.bottom * 0.6 + 0.5)
        out.push({
          rule: 'scroll-end',
          what: name(last),
          detail: `last in ${name(s)}; ends in the home indicator's swipe zone`,
        });
    }
    s.scrollTop = before;
    await frame();
  }

  return out;
}
