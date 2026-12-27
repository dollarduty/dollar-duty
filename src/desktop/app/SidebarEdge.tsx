// The sidebar's edge (model/sidebar-width.ts): a divider that drags the sidebar wider or narrower, as Overleaf's panes
// do, and folds it away when dragged past the fold. It is a focusable separator with its width as its value, so
// the keys move it too. Double-click (or Enter) puts back the default width.
import { type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import { dragWidth, keyWidth, SIDEBAR_MAX, SIDEBAR_MIN } from '../model/sidebar-width';

export function SidebarEdge({
  onWidth,
  onFold,
  onReset,
}: {
  onWidth: (w: number) => void;
  onFold: () => void;
  onReset: () => void;
}) {
  const edge = useRef<HTMLDivElement>(null);
  const drag = useRef<{ start: number; x: number; rtl: boolean } | null>(null);
  const [folding, setFolding] = useState(false);
  const [now, setNow] = useState<number | null>(null);
  const side = () => edge.current?.parentElement?.querySelector<HTMLElement>('[data-dd-sidebar]') ?? null;
  const rtl = () => (edge.current ? getComputedStyle(edge.current).direction === 'rtl' : false);
  const width = () => Math.round(side()?.getBoundingClientRect().width ?? 260);
  // A separator that moves always says where it is (aria-valuenow is required): its width from the first draw.
  // biome-ignore lint/correctness/useExhaustiveDependencies: width() reads the DOM, once
  useLayoutEffect(() => setNow(width()), []);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { start: width(), x: e.clientX, rtl: rtl() };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const w = dragWidth(d.start, d.x, e.clientX, d.rtl);
    setFolding(w === 'fold');
    if (w !== 'fold') {
      setNow(w);
      onWidth(w);
    }
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    setFolding(false);
    if (dragWidth(d.start, d.x, e.clientX, d.rtl) === 'fold') {
      // Folded: the width it had before the drag is kept for when it unfolds.
      onWidth(d.start);
      onFold();
    }
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a separator that moves is focusable, which <hr> is not
    <div
      ref={edge}
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={now ?? undefined}
      title="Drag to resize the sidebar. Double-click for the default width."
      tabIndex={0}
      className="dd-side-edge"
      data-folding={folding || undefined}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        drag.current = null;
        setFolding(false);
      }}
      onDoubleClick={onReset}
      onFocus={() => setNow(width())}
      onKeyDown={(e) => {
        const w = keyWidth(width(), e.key, rtl());
        if (w === null) return;
        e.preventDefault();
        if (w === 'reset') {
          onReset();
          return requestAnimationFrame(() => setNow(width()));
        }
        setNow(w);
        onWidth(w);
      }}
    >
      {folding && <span className="dd-side-edge-note">Release to collapse</span>}
    </div>
  );
}
