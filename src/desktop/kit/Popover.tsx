// A card floating from the control that opened it (react-aria's Popover: it flips to stay on screen). Menus, selects
// and cards sit in one.
//
// By default it is light: Escape closes it, and so does a press anywhere outside it, and that press still does what it
// was aimed at (a row is selected, another cell's card opens), as new YNAB's menus behave. One press closes every card
// it lands outside of, so a category list and the Move card it opened from close together. A second press on the button
// that opened it only closes it. `modal` keeps react-aria's own: the page under it can't be used, and a press outside
// only closes it. Confirmations and cards holding typed work (a note, a reconcile balance) stay modal, so a stray press
// can't throw that work away.
import { type ComponentPropsWithoutRef, type RefObject, useCallback, useContext, useEffect, useRef } from 'react';
import { Popover as AriaPopover, OverlayTriggerStateContext, PopoverContext } from 'react-aria-components';

type Props = Omit<ComponentPropsWithoutRef<typeof AriaPopover>, 'className'> & {
  className?: string;
  modal?: boolean;
  /** Its trigger opens and shuts it: a press there is left to the trigger, or the card would shut and open again. */
  toggles?: boolean;
};

/** An open light card: its element, the control that opened it, and how to close it. Oldest first. */
type Layer = {
  el: HTMLElement;
  trigger: () => Element | null | undefined;
  /** The button whose second press only shuts the card: none while it fades, or when its opener toggles it itself. */
  shutter: () => Element | null | undefined;
  close: () => void;
};
const layers: Layer[] = [];

/** Keeps the rest of this press from the opener, which would open its card again. A keyboard's click is let through. */
function swallowClick(opener: Element) {
  const stop = () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('pointerdown', stop, true);
  };
  const onClick = (e: MouseEvent) => {
    stop();
    if (e.detail === 0 || !(e.target instanceof Node) || !opener.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  document.addEventListener('click', onClick, true);
  // The next press is its own. Added after this one's dispatch, which would call it at once.
  setTimeout(() => document.addEventListener('pointerdown', stop, { capture: true, once: true }), 0);
}

/**
 * The cards a press on `target` closes: every card above the newest one it lands in, except one whose own opener it
 * lands on (the opener toggles its card itself). Cards below the one it lands in stay: they hold it.
 */
export function closedBy(open: readonly Pick<Layer, 'el' | 'trigger'>[], target: Node): number[] {
  let inside = -1;
  open.forEach((l, i) => {
    if (l.el.contains(target)) inside = i;
  });
  const shut: number[] = [];
  for (let i = open.length - 1; i > inside; i--) if (!open[i].trigger()?.contains(target)) shut.push(i);
  return shut;
}

function onPress(e: PointerEvent) {
  const { target } = e;
  if (!(target instanceof Node)) return;
  const plain = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  const again = plain ? layers.find((l) => l.shutter()?.contains(target)) : undefined;
  const opener = again?.shutter();
  // Close every card first, then let the press go on to what it landed on, unless that is the opener of an open card.
  for (const i of closedBy(layers, target)) layers[i]?.close();
  if (!again || !opener) return;
  again.close();
  e.stopPropagation();
  swallowClick(opener);
}

function add(layer: Layer) {
  if (layers.length === 0) document.addEventListener('pointerdown', onPress, true);
  // Under any card opened from inside it: one drawn in the same render as its parent is added before the parent is.
  const opened = layers.findIndex((l) => layer.el.contains(l.trigger() ?? null));
  if (opened < 0) layers.push(layer);
  else layers.splice(opened, 0, layer);
}

function remove(layer: Layer) {
  const i = layers.indexOf(layer);
  if (i >= 0) layers.splice(i, 1);
  if (layers.length === 0) document.removeEventListener('pointerdown', onPress, true);
}

function LightPopover({ toggles, ...props }: ComponentPropsWithoutRef<typeof AriaPopover> & { toggles: boolean }) {
  const state = useContext(OverlayTriggerStateContext);
  const context = useContext(PopoverContext) as { triggerRef?: RefObject<Element | null> } | null;
  const own = props.isOpen != null;
  // Read at press time, so the card always closes through the props it was last drawn with.
  const live = useRef({ props, state, context, own, toggles });
  live.current = { props, state, context, own, toggles };
  const layer = useRef<Layer | null>(null);

  const ref = useCallback((el: HTMLElement | null) => {
    if (layer.current) remove(layer.current);
    layer.current = null;
    if (!el) return;
    // As react-aria draws a modal card: a dialog (unless one is inside already) that can take focus.
    if (!el.querySelector('[role=dialog]')) el.setAttribute('role', 'dialog');
    el.tabIndex = -1;
    layer.current = {
      el,
      trigger: () => (live.current.props.triggerRef ?? live.current.context?.triggerRef)?.current,
      shutter: () => {
        const now = live.current;
        const opener = now.props.isOpen && !now.toggles ? now.props.triggerRef?.current : null;
        // Not a row or link a right-click menu hangs from: a press there still does its own work.
        return opener instanceof Element && opener.matches('button, [aria-haspopup]') ? opener : null;
      },
      close: () => (live.current.own ? live.current.props.onOpenChange?.(false) : live.current.state?.close()),
    };
    add(layer.current);
  }, []);

  useEffect(() => () => void (layer.current && remove(layer.current)), []);

  // A modal card takes focus when it opens, so Escape and the arrow keys reach it; a light one does too, unless
  // something in it (a field, a menu) took focus first.
  const open = own ? props.isOpen : (state?.isOpen ?? true);
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const mine = layer.current;
      // Not from a card opened from this one (a category list from its Move card): that one holds focus by right.
      const above = mine ? layers.slice(layers.indexOf(mine)) : [];
      if (mine && !above.some((l) => l.el.contains(document.activeElement))) mine.el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return <AriaPopover {...props} isNonModal ref={ref} />;
}

export function Popover({
  className,
  placement = 'bottom end',
  offset = 2,
  modal = false,
  toggles = false,
  ...props
}: Props) {
  // One never opened draws nothing: a table has several in every row, and react-aria's costs as much shut as open. Once
  // opened it stays, so it can fade as it shuts.
  const opened = useRef(false);
  if (props.isOpen) opened.current = true;
  if (props.isOpen === false && !opened.current) return null;
  const all = {
    'data-popover': true,
    placement,
    offset,
    ...props,
    ...(toggles && {
      shouldCloseOnInteractOutside: (el: Element) => !props.triggerRef?.current?.contains(el),
    }),
    className: className ? `k-popover ${className}` : 'k-popover',
  };
  // A card given isNonModal (the import tour) stays open until its own buttons close it.
  return modal || props.isNonModal ? <AriaPopover {...all} /> : <LightPopover {...all} toggles={toggles} />;
}
