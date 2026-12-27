// The other view, offered when the window crosses the line while a page is open (src/engine/prefs/view.ts,
// offeredView): a computer's desktop squeezed under 512px wide is offered the phone, and the phone view widened again is
// offered the desktop. Actual swaps its layout in place at the same line (github.com/actualbudget/actual/packages/component-library/src/
// hooks/useResponsive.ts); here the two views are two pages, so a swap is a page load, and it is offered, never forced:
// the person switches when nothing they are typing would be lost.
//
// Both views write each change to this browser's storage as it is made (engine/budget/session/session.ts), and share it, so the
// other view opens on the same budget with every made change. What a page load would lose is an edit still open: a
// field being typed in, a dialog or sheet, or a row not saved yet (a new transaction, a split that doesn't add up), which
// the desktop's register holds with useHoldsEdit. editOpen says whether there is one, and the offer's Switch waits.
import { type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { DESKTOP_MIN_WINDOW, type DeviceView, type View } from '../engine/prefs/view';

const QUERY = `(min-width: ${DESKTOP_MIN_WINDOW}px)`;

function subscribeWindow(changed: () => void) {
  if (typeof matchMedia !== 'function') return () => {};
  const list = matchMedia(QUERY);
  list.addEventListener('change', changed);
  return () => list.removeEventListener('change', changed);
}

/** The view to offer a page showing `here`, redrawn when the window crosses the line; null when there is none. */
export function useViewOffer(view: DeviceView, here: View): View | null {
  return useSyncExternalStore(
    subscribeWindow,
    () => view.offer(here),
    () => null,
  );
}

export interface OfferBar {
  /** Whether to draw the bar: while it is offered, and while it slides away. */
  drawn: boolean;
  /** It is sliding away: drawn, but no longer there to use. */
  leaving: boolean;
  bar: RefObject<HTMLDivElement | null>;
  close(): void;
}

/**
 * The offer as a bar across the top that the page makes room for, as YNAB's notices are. While it is drawn the page's
 * root has data-view-offer, and --offer-room is the height it takes; each view's stylesheet moves its page by that and
 * slides the bar (CSS animations). Closed, it stays away until the window crosses the line back and again.
 */
export function useOfferBar(offer: View | null): OfferBar {
  const bar = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState(false);
  if (!offer && closed) setClosed(false);
  const wanted = offer !== null && !closed;
  const [drawn, setDrawn] = useState(wanted);
  if (wanted && !drawn) setDrawn(true);

  useLayoutEffect(() => {
    if (!drawn) return;
    const root = document.documentElement;
    root.dataset.viewOffer = '';
    return () => {
      delete root.dataset.viewOffer;
    };
  }, [drawn]);

  // The room follows the bar's height, which grows when its words wrap.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!wanted || !el) return;
    const root = document.documentElement;
    const makeRoom = () => root.style.setProperty('--offer-room', `${el.offsetHeight}px`);
    makeRoom();
    const sized = new ResizeObserver(makeRoom);
    sized.observe(el, { box: 'border-box' });
    return () => {
      sized.disconnect();
      root.style.removeProperty('--offer-room');
    };
  }, [wanted]);

  // Kept until it has slid away; with no animation to wait for, it goes at once.
  useLayoutEffect(() => {
    if (wanted || !drawn) return;
    let live = true;
    const motions = bar.current?.getAnimations?.() ?? [];
    if (motions.length === 0) setDrawn(false);
    else void Promise.allSettled(motions.map((m) => m.finished)).then(() => live && setDrawn(false));
    return () => {
      live = false;
    };
  }, [wanted, drawn]);

  return { drawn, leaving: drawn && !wanted, bar, close: () => setClosed(true) };
}

/** The rows held open (useHoldsEdit), each by its own token. */
const holds = new Set<symbol>();
const holdsChanged = new Set<() => void>();
const tellHolds = () => {
  for (const f of holdsChanged) f();
};

/** While `open`, a row this page has not saved yet: a switch to the other view waits until it is saved or dropped. */
export function useHoldsEdit(open: boolean): void {
  useEffect(() => {
    if (!open) return;
    const token = Symbol('edit');
    holds.add(token);
    tellHolds();
    return () => {
      holds.delete(token);
      tellHolds();
    };
  }, [open]);
}

const TYPED = new Set([
  'text',
  'search',
  'number',
  'email',
  'tel',
  'url',
  'password',
  'date',
  'month',
  'time',
  'datetime-local',
]);

/** Whether `el` takes typing: a text field, a text area, a list box to pick from, or editable text. */
function typesIn(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLInputElement) return TYPED.has(el.type);
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLElement && el.isContentEditable;
}

/**
 * Whether this page has an edit open that a page load would lose: a row held (useHoldsEdit), focus in a field, or a
 * dialog or sheet showing. `doc` is the page's document.
 */
export function editOpen(doc: Document): boolean {
  if (holds.size > 0) return true;
  if (typesIn(doc.activeElement)) return true;
  // A phone sheet is a modal <dialog> in its element's shadow: the page behind it, the offer too, takes no clicks while it shows.
  return doc.querySelector('dialog[open], [role="dialog"], [role="alertdialog"]') !== null;
}

/** editOpen, redrawn when focus moves, a held row opens or closes, or a dialog comes or goes. */
export function useEditOpen(
  doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
): boolean {
  const [open, setOpen] = useState(() => (doc ? editOpen(doc) : false));
  useEffect(() => {
    if (!doc) return;
    const check = () => setOpen(editOpen(doc));
    check();
    doc.addEventListener('focusin', check);
    doc.addEventListener('focusout', check);
    holdsChanged.add(check);
    const watch = new MutationObserver(check);
    watch.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'role'] });
    return () => {
      doc.removeEventListener('focusin', check);
      doc.removeEventListener('focusout', check);
      holdsChanged.delete(check);
      watch.disconnect();
    };
  }, [doc]);
  return open;
}
