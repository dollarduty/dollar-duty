// Touch-down highlight for rows and buttons, the way UIKit lists do it: a short delay so a finger
// that is starting to scroll doesn't flash the row, cancelled as soon as the touch becomes a scroll,
// and a brief highlight on a quick tap. Mark elements with `.ios-row` or `data-press`.

let installed = false;

export function installPressFeedback() {
  if (installed || typeof document === 'undefined') return;
  let pressed: Element | null = null;
  let timer = 0;
  let x = 0;
  let y = 0;
  const release = () => {
    clearTimeout(timer);
    pressed?.classList.remove('pressed');
    pressed = null;
  };
  // All five listeners go on or none do: one that fails leaves nothing behind, so a later call starts clean.
  const added: [string, EventListener][] = [];
  const on = (type: string, handler: (e: PointerEvent) => void, options: AddEventListenerOptions) => {
    document.addEventListener(type, handler as EventListener, options);
    added.push([type, handler as EventListener]);
  };
  try {
    on(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        const target = (e.target as Element).closest?.('.ios-row, [data-press]');
        if (!target || (target as HTMLButtonElement).disabled) return;
        release();
        pressed = target;
        x = e.clientX;
        y = e.clientY;
        timer = window.setTimeout(() => pressed?.classList.add('pressed'), 60);
      },
      { capture: true, passive: true },
    );
    on(
      'pointermove',
      (e) => {
        if (pressed && Math.hypot(e.clientX - x, e.clientY - y) > 10) release();
      },
      { capture: true, passive: true },
    );
    on('pointercancel', release, { capture: true, passive: true });
    // iOS Safari applies CSS :active only under a touch listener; this one lets buttons show their press.
    on('touchstart', () => {}, { capture: true, passive: true });
    on(
      'pointerup',
      () => {
        if (!pressed) return;
        const el = pressed;
        clearTimeout(timer);
        el.classList.add('pressed');
        pressed = null;
        window.setTimeout(() => el.classList.remove('pressed'), 110);
      },
      { capture: true, passive: true },
    );
    installed = true;
  } catch (e) {
    for (const [type, handler] of added) document.removeEventListener(type, handler, { capture: true });
    throw e;
  }
}
