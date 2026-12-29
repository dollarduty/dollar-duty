// A card floating from the control that opened it (react-aria's Popover: it flips to stay on screen). Menus, selects
// and cards sit in one.
//
// By default it is light: Escape closes it, and so does a press anywhere outside it, and that press still does what it
// was aimed at (a row is selected, another cell's card opens), as new YNAB's menus behave. One press closes every card
// it lands outside of, so a category list and the Move card it opened from close together. `modal` keeps react-aria's
// own: the page under it can't be used, and a press outside only closes it. Confirmations and cards holding typed work
// (a note, a reconcile balance) stay modal, so a stray press can't throw that work away.
import { type ComponentPropsWithoutRef, type RefObject, useCallback, useContext, useEffect, useRef } from 'react';
import { Popover as AriaPopover, OverlayTriggerStateContext, PopoverContext } from 'react-aria-components';

type Props = Omit<ComponentPropsWithoutRef<typeof AriaPopover>, 'className'> & {
  className?: string;
  modal?: boolean;
  /** Its trigger opens and shuts it: a press there is left to the trigger, or the card would shut and open again. */
  toggles?: boolean;
};

/** An open light card: its element, the control that opened it, and how to close it. Oldest first. */
type Layer = { el: HTMLElement; trigger: () => Element | null | undefined; close: () => void };
const layers: Layer[] = [];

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
  if (!(e.target instanceof Node)) return;
  // Close every card first, then let the press go on to what it landed on: nothing here stops it.
  for (const i of closedBy(layers, e.target)) layers[i]?.close();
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

function LightPopover(props: ComponentPropsWithoutRef<typeof AriaPopover>) {
  const state = useContext(OverlayTriggerStateContext);
  const context = useContext(PopoverContext) as { triggerRef?: RefObject<Element | null> } | null;
  const own = props.isOpen != null;
  // Read at press time, so the card always closes through the props it was last drawn with.
  const live = useRef({ props, state, context, own });
  live.current = { props, state, context, own };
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
  return modal || props.isNonModal ? <AriaPopover {...all} /> : <LightPopover {...all} />;
}
