// Pull to refresh, like UIRefreshControl: pulling a list down past its top (iOS's own rubber band)
// draws the activity indicator's spokes in, and letting go far enough starts a refresh, during
// which the indicator spins. Nothing moves the content from JavaScript; this only reads how far
// iOS has overscrolled (scrollTop goes below zero while it bounces).

const PULL = 70;

const css = `
.ios-refresh { position: fixed; left: 50%; z-index: 4; width: 28px; height: 28px; margin-left: -14px;
  color: var(--ios-secondary-label); opacity: 0; pointer-events: none; }
.ios-refresh.spinning svg { animation: ios-refresh-spin 0.8s steps(8) infinite; }
@keyframes ios-refresh-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ios-refresh.spinning svg { animation-duration: 2.4s; } }
`;

function indicator(): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'ios-refresh';
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-label', 'Refreshing');
  el.hidden = true;
  const spokes = [...Array(8)]
    .map(
      (_, i) =>
        `<rect x="13" y="2" width="2.6" height="7" rx="1.3" transform="rotate(${i * 45} 14.3 14)" data-i="${i}"/>`,
    )
    .join('');
  el.innerHTML = `<svg viewBox="0 0 28.6 28" width="28" height="28" fill="currentColor" aria-hidden="true">${spokes}</svg>`;
  if (!document.getElementById('ios-refresh-style')) {
    const style = document.createElement('style');
    style.id = 'ios-refresh-style';
    style.textContent = css;
    document.head.append(style);
  }
  document.body.append(el);
  return el;
}

/**
 * Watches `source` (the window, or an element whose scrolling descendants matching `scrollers`
 * should refresh) and calls `refresh` when the user pulls past the threshold and lets go.
 * `top` gives where the indicator sits, in px from the top of the screen. Returns a function that
 * stops watching.
 */
export function pullToRefresh(
  source: Window | HTMLElement,
  top: () => number,
  refresh: () => Promise<unknown>,
  scrollers = '*',
) {
  const el = indicator();
  const spokes = Array.from(el.querySelectorAll('rect'));
  let pulled = 0;
  let touching = false;
  let busy = false;
  const offset = (target: EventTarget | null) => {
    if (target === document || target === window || source === window) return window.scrollY;
    return target instanceof HTMLElement ? target.scrollTop : 0;
  };
  const draw = () => {
    el.style.top = `${top() + 10}px`;
    if (busy) return;
    const t = Math.min(1, pulled / PULL);
    el.hidden = t <= 0;
    el.style.opacity = String(Math.min(1, t * 1.4));
    // Spokes appear one by one as you pull, as UIRefreshControl draws them.
    for (const [i, s] of spokes.entries()) s.style.opacity = t * 8 > i ? String(0.25 + (0.75 * i) / 7) : '0';
  };
  const onScroll = (e: Event) => {
    if (source !== window && !(e.target instanceof HTMLElement && e.target.matches(scrollers))) return;
    pulled = Math.max(0, -offset(e.target));
    draw();
  };
  const onTouchStart = () => (touching = true);
  const onTouchEnd = async () => {
    touching = false;
    if (busy || pulled < PULL) return;
    busy = true;
    el.hidden = false;
    el.style.opacity = '1';
    for (const [i, s] of spokes.entries()) s.style.opacity = String(0.25 + (0.75 * i) / 7);
    el.classList.add('spinning');
    try {
      await refresh();
    } finally {
      el.classList.remove('spinning');
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 }).finished.then(() => {
        busy = false;
        pulled = 0;
        el.hidden = true;
      });
    }
  };
  void touching;
  const target: EventTarget = source === window ? window : source;
  target.addEventListener('scroll', onScroll, { capture: true, passive: true });
  target.addEventListener('touchstart', onTouchStart, { passive: true });
  target.addEventListener('touchend', onTouchEnd, { passive: true });
  return () => {
    target.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
    target.removeEventListener('touchstart', onTouchStart);
    target.removeEventListener('touchend', onTouchEnd);
    el.remove();
  };
}
