// The side panel's edge (SidePanel.tsx, model/side-panel-width.ts): a divider at its start that drags it wider or
// narrower, as new YNAB's inspector does, and, as the sidebar's edge (SidebarEdge.tsx), a focusable separator with its
// width as its value, so the keys move it too. Double-click (or Enter) puts back the default width.
import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { dragPanel, keyPanel, panelMost, SIDE_PANEL_MAX_REM, SIDE_PANEL_MIN } from '../model/side-panel-width';

export function PanelEdge({
  label,
  onWidth,
  onReset,
}: {
  label: string;
  onWidth: (w: number) => void;
  onReset: () => void;
}) {
  const edge = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; x: number; rtl: boolean; room: number; page: number; most: number } | null>(
    null,
  );
  const [now, setNow] = useState<number | null>(null);
  const [most, setMost] = useState<number | null>(null);
  const pane = () => edge.current?.parentElement ?? null;
  const width = () => Math.round(pane()?.getBoundingClientRect().width ?? SIDE_PANEL_MIN);
  // The room it shares: the page beside it and itself.
  const room = () => width() + Math.round(pane()?.previousElementSibling?.getBoundingClientRect().width ?? 0);
  // The least the page beside it needs (the budget's one whole month, BudgetPage), set on the row they share.
  const page = () => parseFloat(getComputedStyle(pane() ?? document.body).getPropertyValue('--dd-page-least')) || 0;
  // Its most, at the reader's text size (the stylesheet's is in rem too).
  const cap = () =>
    Math.floor(SIDE_PANEL_MAX_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
  const rtl = () => (edge.current ? getComputedStyle(edge.current).direction === 'rtl' : false);
  const measure = () => {
    setNow(width());
    setMost(panelMost(room(), page(), cap()));
  };
  // A separator that moves always says where it is (aria-valuenow is required), from the first draw.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measure reads the DOM; the first draw is when it is needed
  useLayoutEffect(measure, []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { start: width(), x: e.clientX, rtl: rtl(), room: room(), page: page(), most: cap() };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const w = dragPanel(d.start, d.x, e.clientX, d.rtl, d.room, d.page, d.most);
    setNow(w);
    onWidth(w);
  };
  const reset = () => {
    onReset();
    requestAnimationFrame(measure);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a separator that moves is focusable, which <hr> is not
    <div
      ref={edge}
      role="separator"
      aria-orientation="vertical"
      aria-label={`${label} width`}
      aria-valuemin={SIDE_PANEL_MIN}
      aria-valuemax={most ?? undefined}
      aria-valuenow={now ?? undefined}
      title={`Drag to resize the ${label.toLowerCase()}. Double-click for the default width.`}
      tabIndex={0}
      className="dd-panel-edge"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onDoubleClick={reset}
      onFocus={measure}
      onKeyDown={(e) => {
        const w = keyPanel(width(), e.key, rtl(), room(), page(), cap());
        if (w === null) return;
        e.preventDefault();
        if (w === 'reset') return reset();
        setNow(w);
        onWidth(w);
      }}
    />
  );
}
