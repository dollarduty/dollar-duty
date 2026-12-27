// Which view a device gets: the desktop when its main pointer is a mouse or trackpad, its screen is at
// least 1024px wide and its window at least 512px wide, else the phone. A wide iPad gets the phone too: the desktop is
// made for a mouse and keyboard (cell editing, Tab order, drag and drop, menus on hover). A computer's window narrower
// than 512px gets the phone, as Actual's does (github.com/actualbudget/actual/packages/component-library/src/hooks/useResponsive.ts): the
// grid has no room there. The person can override it once per device, from the desktop's "Phone view" item or the
// phone's "Desktop view" row; that choice is kept under VIEW_KEY.
//
// This is read when a page loads. A window that crosses the line while a page is open is offered the other view
// (offeredView, src/views/view-offer.ts); the page is never swapped under the person.
//
// The inline script in index.html repeats this rule, since it runs before any module loads and moves a bare `/` on to
// the view's own page. test/shell/view-choice.test.ts checks the two agree.
import type { KeyValue } from '../kv';

export type View = 'phone' | 'desktop';

/** The override's key, not under the app's prefix: the inline script in index.html reads it too. */
export const VIEW_KEY = 'dd.view';

/** The narrowest screen the desktop is chosen for, in CSS pixels. */
export const DESKTOP_MIN_SCREEN = 1024;

/** The narrowest window the desktop is chosen for, in CSS pixels: Actual's own line (its `breakpoints.small`). */
export const DESKTOP_MIN_WINDOW = 512;

/** What a device is, for choosing its view: whether its main pointer is fine, its screen's width and its window's. */
export interface Screen {
  finePointer: boolean;
  width: number;
  window: number;
}

/** The view a device gets by what it is, with no override. */
export function naturalView(s: Screen): View {
  return s.finePointer && s.width >= DESKTOP_MIN_SCREEN && s.window >= DESKTOP_MIN_WINDOW ? 'desktop' : 'phone';
}

/** The view for a device: the saved override if there is one, else its pointer, screen and window decide. */
export function viewFor(saved: string | null, s: Screen): View {
  if (saved === 'phone' || saved === 'desktop') return saved;
  return naturalView(s);
}

/**
 * The view to offer a page showing `here`, now that the window is as `s` says: the other view when the device, with no
 * override, would now get it; else null. A person who chose a view keeps it, whatever the window does.
 */
export function offeredView(here: View, saved: string | null, s: Screen): View | null {
  if (saved === 'phone' || saved === 'desktop') return null;
  const natural = naturalView(s);
  return natural === here ? null : natural;
}

/** This device's view, and the person's override of it. */
export interface DeviceView {
  get(): View;
  /** Keep `view` as this device's choice. Where storage is blocked, nothing is kept and the device decides. */
  choose(view: View): void;
  /** The other view, when a page showing `here` should offer it now (offeredView); else null. */
  offer(here: View): View | null;
}

export function deviceView(storage: KeyValue, screen: () => Screen): DeviceView {
  const saved = () => {
    try {
      return storage.getItem(VIEW_KEY);
    } catch {
      return null;
    }
  };
  return {
    get: () => viewFor(saved(), screen()),
    choose: (view) => {
      try {
        storage.setItem(VIEW_KEY, view);
      } catch {}
    },
    offer: (here) => offeredView(here, saved(), screen()),
  };
}

/** This browser's screen, as deviceView reads it; none outside a browser (a phone's, so nothing reads as a computer). */
export function browserScreen(): Screen {
  // biome-ignore lint/style/noRestrictedGlobals: asks whether there is a browser at all, and answers without one
  if (typeof window === 'undefined' || typeof matchMedia !== 'function')
    return { finePointer: false, width: 0, window: 0 };
  // biome-ignore lint/style/noRestrictedGlobals: only in a browser, by the line above
  return { finePointer: matchMedia('(pointer: fine)').matches, width: screen.width, window: window.innerWidth };
}
