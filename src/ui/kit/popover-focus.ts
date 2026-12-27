// The keyboard path through a popover drawn as role="dialog" (the month picker's and the sync line's): focus moves
// into it when it opens, Tab and Shift-Tab go round its controls without leaving it, Escape closes it, and focus goes
// back to what opened it when it goes (UI-05; WAI-ARIA's dialog pattern). A tap outside is the popover's own backdrop.
import { type RefObject, useEffect } from 'react';
import { useBack } from './back';

/** The controls Tab reaches in `box`, in order: enabled, and not inside a part hidden from assistive tech. */
const reachable = (box: HTMLElement) =>
  [
    ...box.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
  ].filter((el) => !el.matches(':disabled') && !el.closest('[aria-hidden="true"], [inert]'));

/**
 * Keeps focus in `box` while it is in the page. `placed` is false while the popover is still hidden, being measured:
 * focus waits for it. `first` picks the control to focus on opening (the first one Tab reaches if it finds none); with
 * none, the box itself takes focus, so it needs tabindex="-1".
 */
export function usePopoverFocus(
  box: RefObject<HTMLElement | null>,
  placed: boolean,
  onClose: () => void,
  first?: (box: HTMLElement) => HTMLElement | null,
) {
  useBack(true, onClose);

  // On opening, what had focus is where focus goes back to when the popover goes.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const el = box.current;
    return () => {
      // Only if focus was still with the popover (or lost with it): a tap elsewhere that moved it is left alone.
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || el?.contains(now)))
        opener.focus({ preventScroll: true });
    };
  }, [box]);

  useEffect(() => {
    const el = box.current;
    if (placed && el) (first?.(el) ?? reachable(el)[0] ?? el).focus({ preventScroll: true });
  }, [box, placed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose();
      const el = box.current;
      if (e.key !== 'Tab' || !el) return;
      const controls = reachable(el);
      e.preventDefault();
      if (!controls.length) return el.focus();
      const at = controls.indexOf(document.activeElement as HTMLElement);
      const next =
        at < 0
          ? e.shiftKey
            ? controls.length - 1
            : 0
          : (at + (e.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [box, onClose]);
}
