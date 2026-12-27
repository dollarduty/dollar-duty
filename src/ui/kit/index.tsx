// Native-feeling building blocks for the iPhone: custom elements that own motion and gestures,
// and small React helpers for using them.
import { type DetailedHTMLProps, type HTMLAttributes, type RefObject, useEffect, useRef } from 'react';
import { defineSheet, IosSheet } from './sheet';
import { defineNavStack, IosNavStack } from './nav-stack';
import { installDoneKey } from './keyboard-done';
import { installPressFeedback } from './press';
import { installScrollIndicator } from './scroll-indicator';
import { installRotateUnstick } from './rotate-unstick';
import { installSafeTopHold } from './hold-safe-top';

export { IosSheet, IosNavStack };
export { goBack, onBack, useBack } from './back';
export { SlideUp } from './slide-up';
export { ActionSheet } from './action-sheet';
export { Check, CloseButton, ConfirmButton, SearchField, Section, SelectRow } from './form-parts';
export { primeKeyboard } from './keyboard';
export { keepScroll, useKeptScroll } from './kept-scroll';
export { Dock } from './dock';
export { FitText } from './fit-text-box';
export { SummaryPill } from './summary-pill';
export { Collapse } from './collapse';
export { FLOOR_PX, fitText } from './fit-text';
export { Icon, LockGlyph } from './icon';
export { MorePages, type ReadPages, usePages } from './pages';
export { byDay, byMonth, type Day, dayHeading, monthHeading, rowDay } from './days';
export {
  BarActions,
  BarMenu,
  hideAmountsItem,
  installAppItem,
  type MenuItem,
  menuIcon,
  settingsItem,
} from './bar-menu';
export { applyFreshTillKey, applyKey, applyTillKey, NumberKeys } from './keys';
export { tap } from './haptics';
export { useBoundElement } from './bound-element';
export { HOLD_MENU_MS, useHoldMenu } from './hold-menu';
export { SearchBox } from './search-box';
export { installStatusBar } from './status-bar';
export { pullToRefresh } from './pull-refresh';
export { swipePages } from './swipe-pages';
export { useTappedAgain } from './tapped-again';
export { reorderable, useReorder } from './reorder';
export { type FileToShare, shareFiles } from './share-files';

/**
 * Registers the custom elements, the press highlight, the done key and the scroll indicator. Nothing happens when this module loads; the composition root
 * calls this once. Calling it again changes nothing, and if one step fails the next call finishes the rest.
 */
export function installIos() {
  defineSheet();
  defineNavStack();
  installPressFeedback();
  installDoneKey();
  installScrollIndicator();
  installRotateUnstick();
  installSafeTopHold();
}

type ElementProps<T> = DetailedHTMLProps<HTMLAttributes<T>, T>;

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'ios-sheet': ElementProps<IosSheet> & { label?: string; detent?: 'medium' };
      'ios-nav-stack': ElementProps<IosNavStack>;
      'ios-page': ElementProps<HTMLElement> & { heading?: string };
    }
  }
}

/** Calls `handler` for a custom element's event; the latest handler is always used. */
export function useElementEvent<D = unknown>(
  ref: RefObject<EventTarget | null>,
  type: string,
  handler: (detail: D) => void,
) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const listener = (e: Event) => latest.current((e as CustomEvent<D>).detail);
    el.addEventListener(type, listener);
    return () => el.removeEventListener(type, listener);
  }, [ref, type]);
}
export { FLAG_COLORS } from './flag-colors';
export { CappedMoney } from './capped-money';
export { segmented } from './segmented';
export { PendingRows } from './pending-rows';

// A style may set the page's custom properties (`style={{ '--i': i }}`): React sets them with setProperty, as written.
declare module 'react' {
  interface CSSProperties {
    [property: `--${string}`]: string | number | undefined;
  }
}
