// The scroll indicator iOS draws: a slim thumb, in the top layer, that floats over the right edge of whatever is scrolling, and fades away a
// moment after it stops. The browser's own scrollbar is hidden (components.css) because it takes a column of the page
// and stays on screen. Scroll events do not bubble, so one capturing listener on the document sees them all.
// An element that should show none (a picker wheel) carries `data-no-scroll-indicator`.
// A scroller with something pinned at its top (a bar that sticks in the list) names it in `data-scroll-indicator-below`,
// a selector; the track then starts under that element's bottom edge, measured, not under the scroller's padding.

let installed = false;

const THUMB = 3;
const EDGE = 2;
const MIN_THUMB = 36;
const FADE_AFTER_MS = 800;

/** How far down the scroller the track starts: under what is pinned at its top, else under its padding (capped). */
function insetOf(el: Element): number {
  if (el === document.scrollingElement) return 0;
  const padding = Number.parseFloat(getComputedStyle(el).paddingTop) || 0;
  const below = el.getAttribute('data-scroll-indicator-below');
  const pinned = below ? el.querySelector(below) : null;
  if (!pinned) return Math.min(80, padding);
  // The pinned element's bottom, and the list's padding under it: the same gap the rows keep beneath it.
  const bottom = pinned.getBoundingClientRect().bottom - el.getBoundingClientRect().top + padding;
  return Math.max(0, Math.min(el.clientHeight, bottom));
}

export function installScrollIndicator() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const thumb = document.createElement('div');
  thumb.className = 'ios-scroll-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  // A popover lives in the top layer, where a sheet's modal <dialog> is too: the thumb has to be there to show over it.
  thumb.setAttribute('popover', 'manual');
  document.body.append(thumb);
  const lastTop = new WeakMap<Element, number>();
  let fade = 0;

  document.addEventListener(
    'scroll',
    (e) => {
      const target = e.target;
      const el = target instanceof Document ? target.scrollingElement : target instanceof Element ? target : null;
      if (!el || el.closest('[data-no-scroll-indicator]')) return;
      // Only a move up or down shows it: a sideways scroll (the month strip) leaves it be.
      const top = el.scrollTop;
      const moved = (lastTop.get(el) ?? 0) !== top;
      lastTop.set(el, top);
      const view =
        el === document.scrollingElement
          ? { top: 0, right: window.innerWidth, height: window.innerHeight }
          : el.getBoundingClientRect();
      const range = el.scrollHeight - el.clientHeight;
      if (!moved || range <= 1) return;
      // Content starts below a bar the page pads for, so the track does too.
      const inset = insetOf(el);
      const track = el.clientHeight - inset - 4;
      if (track <= 0) return;
      const height = Math.max(MIN_THUMB, Math.min(track, (track * el.clientHeight) / el.scrollHeight));
      const y = view.top + inset + (top / range) * (track - height);
      thumb.style.height = `${height}px`;
      thumb.style.transform = `translate(${view.right - THUMB - EDGE}px, ${y}px)`;
      if (!thumb.classList.contains('on')) {
        // Shown afresh, so that it stacks above a sheet opened since it was last up.
        thumb.hidePopover?.();
        thumb.showPopover?.();
      }
      thumb.classList.add('on');
      clearTimeout(fade);
      fade = window.setTimeout(() => thumb.classList.remove('on'), FADE_AFTER_MS);
    },
    { capture: true, passive: true },
  );
}
