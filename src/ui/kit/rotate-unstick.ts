// Turned to landscape and back, an iPhone home-screen app (iPhone 15, iOS 27.2) can leave the page itself scrolled by
// the landscape side inset (59px) even where the page cannot scroll (the Budget tab locks it with overflow: hidden and
// scrolls its own list). WebKit then lays out and hit-tests the fixed bar and list 59px above where it still paints
// them: taps land on the wrong row, and the bottom strip hits the bare page, so nothing there scrolls or responds. A
// page that cannot scroll is put back at the top as soon as a turn scrolls it. A focused text field is left alone: iOS
// scrolls a locked page on purpose to show it above the keyboard.

type Win = Pick<
  Window,
  | 'innerWidth'
  | 'scrollX'
  | 'scrollY'
  | 'scrollTo'
  | 'addEventListener'
  | 'removeEventListener'
  | 'getComputedStyle'
  | 'setTimeout'
  | 'clearTimeout'
> & {
  document: Pick<Document, 'documentElement' | 'activeElement'>;
};

/** How long after a turn iOS may still scroll the page. */
const SETTLE_MS = 2000;

function typing(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable) return true;
  return (
    el.tagName === 'INPUT' &&
    !/^(button|checkbox|radio|range|submit|reset|color|file|image)$/.test((el as HTMLInputElement).type)
  );
}

/** Puts a page that cannot scroll back at the top, if a turn left it scrolled. True when it moved it. */
export function unstickLockedPage(win: Win): boolean {
  if (win.scrollX === 0 && win.scrollY === 0) return false;
  const root = win.document.documentElement;
  if (win.getComputedStyle(root).overflowY !== 'hidden') return false;
  if (typing(win.document.activeElement)) return false;
  win.scrollTo(0, 0);
  return true;
}

/**
 * Watches for turns (a resize that changes the width: a keyboard changes only the height). For a while after one, the
 * page is unstuck the moment iOS scrolls it or resizes it: a scroll event comes before the frame is drawn, so the
 * scrolled page is never shown. Undone on a timer, it stayed scrolled for about 230ms, and the list jumped up and back.
 */
/** The windows it is installed on: installIos may be called again, and a second install must change nothing. */
const installedOn = new WeakSet<object>();

export function installRotateUnstick(win: Win = window): () => void {
  if (installedOn.has(win)) return () => undefined;
  installedOn.add(win);
  let width = win.innerWidth;
  let settlingUntil = 0;
  let last = 0;
  const settling = () => Date.now() < settlingUntil;
  const onResize = () => {
    if (win.innerWidth !== width) {
      width = win.innerWidth;
      settlingUntil = Date.now() + SETTLE_MS;
      win.clearTimeout(last);
      // A last look once it has settled, in case iOS moved the page without a scroll event.
      last = win.setTimeout(() => unstickLockedPage(win), SETTLE_MS);
    }
    if (settling()) unstickLockedPage(win);
  };
  const onScroll = () => {
    if (settling()) unstickLockedPage(win);
  };
  win.addEventListener('resize', onResize);
  win.addEventListener('scroll', onScroll);
  return () => {
    installedOn.delete(win);
    win.removeEventListener('resize', onResize);
    win.removeEventListener('scroll', onScroll);
    win.clearTimeout(last);
  };
}
