// Turned from landscape back to portrait (iPhone 15, iOS 27.2, home-screen app), iOS reports a 59px top safe area for
// about 300ms: from the resize that changes the width until the resize that follows orientationchange. At rest it is 0
// in both orientations. Every bar padded by it grew 59px for that moment and the Budget list jumped down and back. So
// the app reads the top inset through --safe-top, falling back to env(safe-area-inset-top): it is unset at rest, and
// during a turn it holds the inset as it was before the turn began, until the turn has settled.

type Win = Pick<
  Window,
  'innerWidth' | 'addEventListener' | 'removeEventListener' | 'getComputedStyle' | 'setTimeout' | 'clearTimeout'
> & {
  document: Pick<Document, 'documentElement' | 'createElement' | 'body'>;
};

/** The longest a hold lasts, should no orientationchange come (an iPad's split view changes the width without one). */
const HOLD_MS = 1500;
/** After orientationchange, the resize that settles it usually comes within a frame or two; this is the backstop. */
const AFTER_TURN_MS = 400;

/** The windows it is installed on: installIos may be called again, and a second install must change nothing. */
const installedOn = new WeakSet<object>();

export function installSafeTopHold(win: Win = window): () => void {
  if (installedOn.has(win)) return () => undefined;
  installedOn.add(win);
  const root = win.document.documentElement;
  const probe = win.document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:fixed;top:0;left:0;width:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top)';
  win.document.body.appendChild(probe);
  const read = () => win.getComputedStyle(probe).paddingTop;

  let steady = read();
  let width = win.innerWidth;
  let holding = false;
  let turned = false;
  let timer = 0;

  const settle = () => {
    win.clearTimeout(timer);
    holding = false;
    turned = false;
    root.style.removeProperty('--safe-top');
    steady = read();
  };
  const onResize = () => {
    if (win.innerWidth !== width) {
      width = win.innerWidth;
      if (!holding) {
        holding = true;
        root.style.setProperty('--safe-top', steady);
      }
      turned = false;
      win.clearTimeout(timer);
      timer = win.setTimeout(settle, HOLD_MS);
    } else if (holding && turned) {
      settle();
    } else if (!holding) {
      steady = read();
    }
  };
  const onTurn = () => {
    if (!holding) return;
    turned = true;
    win.clearTimeout(timer);
    timer = win.setTimeout(settle, AFTER_TURN_MS);
  };
  win.addEventListener('resize', onResize);
  win.addEventListener('orientationchange', onTurn);
  return () => {
    installedOn.delete(win);
    win.removeEventListener('resize', onResize);
    win.removeEventListener('orientationchange', onTurn);
    win.clearTimeout(timer);
    root.style.removeProperty('--safe-top');
    probe.remove();
  };
}
