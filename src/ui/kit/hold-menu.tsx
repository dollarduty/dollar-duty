// A row's menu, opened the way an iPhone opens a context menu: touch and hold. While the finger rests the row sinks a
// little, as if pressed; at the hold it gives one haptic tap, lifts out of the list above a dimmed, blurred page, and
// its menu grows out of it, below or above, wherever there is room. The finger may slide onto an item and let go to
// pick it, or let go first and tap one. A tap on the dimmed page, Escape or a scroll puts the row back. A right click,
// or the keyboard's menu key, opens the same menu. The rows are the "…" menu's (bar-menu.tsx), so both look one.
//
// A finger that moves before the hold is a scroll or a swipe, and nothing happens. Once the menu is up, the finger
// drags over the menu, not the page, and the tap that started it never reaches the row.
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MenuItem } from './bar-menu';
import { useBoundElement } from './bound-element';
import { springDuration, springEasing } from './motion';
import { usePopoverFocus } from './popover-focus';
import { REORDER_LIFT } from './reorder';

/** How long a finger rests before the menu opens: about UIKit's context menu. */
export const HOLD_MENU_MS = 480;
/** How far a finger may drift and still be holding, not scrolling. */
const SLOP_PX = 8;
/** The gap between the lifted row and its menu, and the room kept at the screen's edges. */
const GAP = 10;
const EDGE = 12;
/** How much the lifted row grows, as UIKit's preview does. */
const LIFT_SCALE = 1.025;
/** How far the row sinks under a resting finger, and after how long it starts to. */
const SINK_SCALE = 0.965;
const SINK_DELAY_MS = 110;

export interface HoldMenuOptions {
  /** What the menu is for, read out as the dialog's name. */
  label: string;
  /** The haptic tap as the menu opens and as a sliding finger passes onto an item. Callers check the person's setting. */
  haptic?: () => void;
}

type Open = { rect: DOMRect; source: HTMLElement; dragging: boolean };

/**
 * Makes the element `ref` holds open `groups` as a menu on touch and hold, or a right click. Render what it returns.
 * With no groups (null or empty) the element behaves as before.
 */
export function useHoldMenu(
  ref: RefObject<HTMLElement | null>,
  groups: MenuItem[][] | null,
  options: HoldMenuOptions,
): ReactNode {
  const [open, setOpen] = useState<Open | null>(null);
  const latest = useRef({ options, enabled: Boolean(groups?.some((g) => g.length)) });
  latest.current = { options, enabled: Boolean(groups?.some((g) => g.length)) };
  /** Set while the menu is up and the finger that opened it is still down: its moves and lift are the menu's. */
  const drag = useRef<{ pointer: number; x: number; y: number; moved: boolean } | null>(null);
  const hover = useRef<(x: number, y: number) => void>(() => {});
  const release = useRef<(x: number, y: number) => void>(() => {});

  useBoundElement(ref, (el) => {
    let timer = 0;
    let start: { x: number; y: number; pointer: number } | null = null;
    /** The finger that opened the menu is still on the glass, even if iOS has cancelled its pointer (`lost`). */
    let held = false;
    el.classList.add('holdable');
    // The row sinks while the finger rests: not at once, so a tap or the start of a scroll doesn't flinch it, and
    // easing in, so it reads as pressure building. Let go early and it springs back up.
    let sink: Animation | null = null;
    const sinkIn = () => {
      if (springDuration() === 1) return;
      sink = el.animate([{ scale: 1 }, { scale: SINK_SCALE }], {
        duration: HOLD_MENU_MS - SINK_DELAY_MS,
        delay: SINK_DELAY_MS,
        easing: 'cubic-bezier(0.3, 0, 0.4, 1)',
        fill: 'forwards',
      });
    };
    const sinkOut = (spring: boolean) => {
      if (!sink) return;
      const now = getComputedStyle(el).scale;
      sink.cancel();
      sink = null;
      if (spring && now !== 'none' && now !== '1')
        el.animate([{ scale: now }, { scale: 1 }], { duration: springDuration(), easing: springEasing(true) });
    };
    /**
     * iOS starts its own text selection on a long press, about when the menu opens: on the row, or on the menu's layer
     * if that is up first, it selects the page. From the finger's touch to its lift nothing may be selected.
     */
    let unfreeze: (() => void) | null = null;
    const freezeSelection = () => {
      if (unfreeze) return;
      const root = document.documentElement;
      const noSelect = (e: Event) => e.preventDefault();
      root.classList.add('holding');
      document.addEventListener('selectstart', noSelect, { capture: true });
      unfreeze = () => {
        root.classList.remove('holding');
        document.removeEventListener('selectstart', noSelect, { capture: true });
        unfreeze = null;
      };
    };
    const thaw = () => unfreeze?.();
    const cancel = (keepFrozen = false) => {
      clearTimeout(timer);
      start = null;
      sinkOut(true);
      if (!keepFrozen) thaw();
    };
    const show = (dragging: boolean) => {
      // Measured at its own size: the sink is undone first, or the copy would be lifted from the sunk size.
      sinkOut(false);
      getSelection()?.removeAllRanges();
      const rect = el.getBoundingClientRect();
      setOpen({ rect, source: el, dragging });
      latest.current.options.haptic?.();
    };
    /**
     * The click that ends the touch that opened the menu is the menu's, not the row's: a click on the row is dropped
     * from the hold until a moment after the finger lifts, however long it rested. A tap on an item is let through.
     */
    let unswallow: (() => void) | null = null;
    const swallowRowClicks = () => {
      const swallow = (c: Event) => {
        if (!(c.target instanceof Node && el.contains(c.target))) return;
        c.stopPropagation();
        c.preventDefault();
      };
      document.addEventListener('click', swallow, { capture: true });
      unswallow = () => document.removeEventListener('click', swallow, { capture: true });
    };
    const lifted = () => {
      const done = unswallow;
      unswallow = null;
      if (done) setTimeout(done, 400);
    };
    const down = (e: PointerEvent) => {
      // A mouse opens it by its right button (contextmenu below); a hold is for fingers and pens.
      if (!latest.current.enabled || e.pointerType === 'mouse' || e.button !== 0 || start) return;
      start = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
      freezeSelection();
      sinkIn();
      timer = window.setTimeout(() => {
        if (!start) return;
        drag.current = { ...start, moved: false };
        held = true;
        start = null;
        swallowRowClicks();
        show(true);
      }, HOLD_MENU_MS);
    };
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (d && e.pointerId === d.pointer) {
        // The menu can open right under a resting finger, where neither side of the row has room: until the finger
        // slides, it is on no item.
        if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) <= SLOP_PX) return;
        d.moved = true;
        return hover.current(e.clientX, e.clientY);
      }
      if (start && e.pointerId === start.pointer && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLOP_PX)
        cancel();
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      if (d && e.pointerId === d.pointer) {
        drag.current = null;
        held = false;
        lifted();
        thaw();
        if (d.moved) release.current(e.clientX, e.clientY);
        return;
      }
      if (start && e.pointerId === start.pointer) cancel();
    };
    const lost = (e: PointerEvent) => {
      if (drag.current && e.pointerId === drag.current.pointer) {
        drag.current = null;
        lifted();
      }
      // iOS cancels the pointer as its own long press begins, a selection among what it may start: selection stays
      // off until the finger is off the glass (touchend below).
      if (start && e.pointerId === start.pointer) cancel(true);
    };
    const fingerOff = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      held = false;
      thaw();
    };
    // Once up, the finger moves over the menu: not the page, a sheet behind it, a row's swipe or the month pager. Until
    // it lifts, not only while its pointer lasts: a page that scrolled under it would close the menu.
    const touchmove = (e: TouchEvent) => {
      if (!held) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const menu = (e: MouseEvent) => {
      if (!latest.current.enabled) return;
      // iOS and Android raise their own callout on a hold; the menu is the one to show.
      e.preventDefault();
      if (drag.current || start) return;
      show(false);
    };
    // A row that also reorders (reorder.ts, withMenu) lifts out of the menu once dragged: the menu goes at once.
    const reorder = () => {
      if (!drag.current) return;
      drag.current = null;
      held = false;
      lifted();
      thaw();
      setOpen(null);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('contextmenu', menu);
    el.addEventListener(REORDER_LIFT, reorder);
    document.addEventListener('pointermove', move, { capture: true, passive: true });
    document.addEventListener('pointerup', up, { capture: true });
    document.addEventListener('pointercancel', lost, { capture: true });
    document.addEventListener('touchmove', touchmove, { capture: true, passive: false });
    // A scroll before the hold is a scroll.
    const scrolled = () => cancel();
    document.addEventListener('scroll', scrolled, { capture: true, passive: true });
    document.addEventListener('touchend', fingerOff, { capture: true, passive: true });
    document.addEventListener('touchcancel', fingerOff, { capture: true, passive: true });
    return () => {
      cancel();
      thaw();
      unswallow?.();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('contextmenu', menu);
      el.removeEventListener(REORDER_LIFT, reorder);
      document.removeEventListener('pointermove', move, { capture: true });
      document.removeEventListener('pointerup', up, { capture: true });
      document.removeEventListener('pointercancel', lost, { capture: true });
      document.removeEventListener('touchmove', touchmove, { capture: true });
      document.removeEventListener('scroll', scrolled, { capture: true });
      document.removeEventListener('touchend', fingerOff, { capture: true });
      document.removeEventListener('touchcancel', fingerOff, { capture: true });
      el.classList.remove('holdable');
    };
  });

  if (!open || !groups) return null;
  return createPortal(
    <HoldMenuPanel
      key={open.rect.top}
      open={open}
      groups={groups}
      label={options.label}
      haptic={options.haptic}
      bind={(h, r) => {
        hover.current = h;
        release.current = r;
      }}
      onGone={() => setOpen(null)}
    />,
    document.body,
  );
}

/** What the copy's own box keeps from the stylesheet: its place and size are the lifted holder's. */
const OWN_BOX =
  /^(width|height|min-|max-|margin|position|inset|top|left|right|bottom|transform|translate|scale|rotate|visibility|transition|animation|z-index)/;

/** Writes each element's computed style onto its copy, so the copy looks the same wherever it is put. */
function bakeStyles(from: Element, to: Element, root = true) {
  if (to instanceof HTMLElement || to instanceof SVGElement) {
    const style = getComputedStyle(from);
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i);
      if (name.startsWith('--') || /^(transition|animation)/.test(name) || (root && OWN_BOX.test(name))) continue;
      to.style.setProperty(name, style.getPropertyValue(name));
    }
  }
  for (let i = 0; i < from.children.length && i < to.children.length; i++)
    bakeStyles(from.children[i], to.children[i], false);
}

function HoldMenuPanel({
  open,
  groups,
  label,
  haptic,
  bind,
  onGone,
}: {
  open: Open;
  groups: MenuItem[][];
  label: string;
  haptic?: () => void;
  bind: (hover: (x: number, y: number) => void, release: (x: number, y: number) => void) => void;
  onGone: () => void;
}) {
  const { rect, source } = open;
  const box = useRef<HTMLDivElement>(null);
  const lift = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{
    shift: number;
    top: number;
    above: boolean;
    side: 'left' | 'right';
    x: number;
  } | null>(null);
  const [closing, setClosing] = useState(false);
  const [hot, setHot] = useState<string | null>(null);
  const picked = useRef<MenuItem | null>(null);
  const rtl = getComputedStyle(source).direction === 'rtl';

  // The lifted row is a copy of the row, drawn with what it inherits, so it looks the same away from its list.
  useLayoutEffect(() => {
    const holder = lift.current;
    if (!holder) return;
    const copy = source.cloneNode(true) as HTMLElement;
    copy.classList.remove('pressed', 'holdable');
    copy.removeAttribute('id');
    copy.inert = true;
    // Its look is baked in, element by element: a row's styles often hang on its list (".tab-stack .reg-row"), which
    // the copy, out on the page's top layer, is not inside.
    // As it rests, not pressed, and not partway through a transition back from its press tint.
    const pressed = source.classList.contains('pressed');
    const transition = source.style.transition;
    source.classList.remove('pressed');
    source.style.transition = 'none';
    bakeStyles(source, copy);
    source.style.transition = transition;
    if (pressed) source.classList.add('pressed');
    const style = getComputedStyle(source);
    for (let i = 0; i < style.length; i++) {
      const name = style.item(i);
      if (name.startsWith('--')) holder.style.setProperty(name, style.getPropertyValue(name));
    }
    holder.style.color = style.color;
    holder.style.font = style.font;
    holder.append(copy);
    source.classList.add('hold-lifted');
    return () => source.classList.remove('hold-lifted');
  }, [source]);

  // Where the menu goes: under the row, else over it; when neither fits, the row moves up to make room, as UIKit's does.
  useLayoutEffect(() => {
    const menu = box.current;
    if (!menu) return;
    const h = menu.offsetHeight;
    const vh = window.innerHeight;
    // The top inset while a turn holds it, and the room the other view's offer takes (views/view-offer.ts).
    const root = getComputedStyle(document.documentElement);
    const top = Math.max(
      ...['--safe-top', '--offer-room'].map((p) => Number.parseFloat(root.getPropertyValue(p)) || 0),
    );
    const floor = vh - EDGE;
    const ceiling = top + EDGE;
    let shift = 0;
    let above = false;
    if (rect.bottom + GAP + h > floor) {
      if (rect.top - GAP - h >= ceiling) above = true;
      else shift = Math.max(floor - (rect.bottom + GAP + h), ceiling - rect.top);
    }
    const menuTop = above ? rect.top - GAP - h : rect.bottom + shift + GAP;
    const w = menu.offsetWidth;
    // At the row's start edge, its inset kept, within the screen.
    const inset = 16;
    const x = rtl ? Math.max(EDGE, window.innerWidth - rect.right + inset) : Math.max(EDGE, rect.left + inset);
    setPlace({
      shift,
      top: Math.max(ceiling, Math.min(menuTop, floor - h)),
      above,
      side: rtl ? 'right' : 'left',
      x: Math.min(x, window.innerWidth - w - EDGE),
    });
  }, [rect, rtl]);

  const close = () => {
    if (closing) return;
    setClosing(true);
    // The pick runs as the menu goes, so its sheet rises while the row settles back.
    const item = picked.current;
    if (item) item.onSelect();
    window.setTimeout(onGone, springDuration() === 1 ? 0 : 260);
  };
  usePopoverFocus(box, Boolean(place) && !open.dragging, close);

  // A finger still down slides over the items, each lighting as it passes, and lets go on one to pick it.
  const itemAt = (x: number, y: number) => {
    const at = document.elementFromPoint(x, y)?.closest<HTMLButtonElement>('.hold-menu .bar-menu-item');
    return at && !at.disabled ? at : null;
  };
  bind(
    (x, y) => {
      const at = itemAt(x, y)?.dataset.label ?? null;
      if (at !== hot) {
        if (at) haptic?.();
        setHot(at);
      }
    },
    (x, y) => {
      const at = itemAt(x, y)?.dataset.label;
      setHot(null);
      const item = at ? groups.flat().find((i) => i.label === at) : undefined;
      if (item) {
        picked.current = item;
        close();
      }
    },
  );

  // Scrolling behind it (a wheel, say), or the window changing size, puts the row back. The menu's own scroll does not.
  useEffect(() => {
    const away = (e: Event) => {
      if (!(e.target instanceof Node && box.current?.contains(e.target))) close();
    };
    window.addEventListener('resize', away);
    document.addEventListener('scroll', away, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', away);
      document.removeEventListener('scroll', away, { capture: true });
    };
  });

  const style = place
    ? ({
        top: place.top,
        [place.side]: place.x,
        transformOrigin: `${place.above ? 'bottom' : 'top'} ${place.side}`,
      } as const)
    : { top: 0, left: 0, visibility: 'hidden' as const };
  return (
    <div className={`hold-menu-layer ${closing ? 'closing' : ''}`}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes the menu; Escape and its items are the keyboard path */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes the menu; Escape and its items are the keyboard path */}
      <div className="hold-menu-dim" onClick={close} onContextMenu={(e) => e.preventDefault()} />
      <div
        className="hold-menu-lift"
        ref={lift}
        aria-hidden="true"
        style={{
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          ['--lift-y' as string]: `${place?.shift ?? 0}px`,
          ['--lift-scale' as string]: LIFT_SCALE,
        }}
      />
      <div
        className={`bar-menu hold-menu ${place?.above ? 'above' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        ref={box}
        style={style}
      >
        {groups
          .filter((g) => g.length)
          .map((items, g) => (
            // biome-ignore lint/a11y/useSemanticElements: a group of the menu's rows, not a form fieldset
            <div key={g} className="bar-menu-group" role="group">
              {items.map((item) => (
                <button
                  type="button"
                  key={item.label}
                  data-label={item.label}
                  className={`bar-menu-item ${hot === item.label ? 'hot' : ''} ${item.destructive ? 'destructive' : ''}`}
                  disabled={item.disabled}
                  aria-pressed={item.checked}
                  onClick={() => {
                    picked.current = item;
                    close();
                  }}
                >
                  <span className="bar-menu-icon">{item.icon}</span>
                  <span className="bar-menu-text">
                    {item.label}
                    {item.detail && <span className="bar-menu-detail">{item.detail}</span>}
                  </span>
                </button>
              ))}
            </div>
          ))}
      </div>
    </div>
  );
}
