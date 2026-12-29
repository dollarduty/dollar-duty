// The side panel docked at the reading end beside the page, under the title bar: the
// budget's inspector (budget/Inspector.tsx) or a loan's payoff (accounts/LoanPanel.tsx). One frame for both: its head
// (a title, a line under it if it has one, any actions, ✕), its scrolling body, and its edge, which drags it wider
// or narrower (PanelEdge.tsx). Both share one width, kept in this browser, so the panel keeps its size whichever it
// shows. ✕ or Escape shuts it; a new ask brings focus to its title, so the keyboard is where the eyes went.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { SIDE_PANEL_WIDTH_KEY, storedPanelWidth } from '../model/side-panel-width';
import { IconButton, Stack } from '../kit';
import { PanelEdge } from './PanelEdge';

// The width its edge was dragged to (null: the stylesheet's), shared by every panel, kept a moment after a drag settles.
let width: number | null = (() => {
  try {
    return storedPanelWidth(localStorage.getItem(SIDE_PANEL_WIDTH_KEY));
  } catch {
    return null;
  }
})();
const watchers = new Set<() => void>();
let keepTimer: ReturnType<typeof setTimeout> | undefined;

function setWidth(w: number | null): void {
  width = w;
  for (const watch of watchers) watch();
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => {
    try {
      if (w === null) localStorage.removeItem(SIDE_PANEL_WIDTH_KEY);
      else localStorage.setItem(SIDE_PANEL_WIDTH_KEY, String(w));
    } catch {
      // Storage is blocked: the width lasts the visit.
    }
  }, 200);
}

function usePanelWidth(): number | null {
  return useSyncExternalStore(
    (watch) => {
      watchers.add(watch);
      return () => watchers.delete(watch);
    },
    () => width,
  );
}

export function SidePanel({
  className,
  label,
  titleId,
  title,
  subtitle,
  actions,
  asked,
  shows,
  onClose,
  children,
}: {
  /** What it shows, as a class beside dd-panel (dd-inspector). */
  className: string;
  /** Its name, for ✕ and the edge: "Inspector". */
  label: string;
  titleId: string;
  title: ReactNode;
  subtitle: ReactNode;
  actions?: ReactNode;
  /** Counts up with each ask while open; each brings focus to the title. */
  asked: number;
  /** What it is about: when this changes, its body starts from the top again. */
  shows?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const w = usePanelWidth();
  const head = useRef<HTMLHeadingElement>(null);
  // Only an ask brings focus here: a category picked by a click on its row, or by its checkbox, leaves the focus in the
  // table (without this, a name's click took it, so the Budgeted field it opens lost it).
  useEffect(() => {
    if (asked) head.current?.focus();
  }, [asked]);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shows !== undefined && body.current) body.current.scrollTop = 0;
  }, [shows]);
  return (
    <aside
      className={`dd-panel ${className}`}
      style={w === null ? undefined : { width: w }}
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        // A menu or dialog opened from it takes its own Escape.
        if (e.key !== 'Escape' || (e.target as HTMLElement).closest('[role="dialog"],[role="listbox"],[role="menu"]'))
          return;
        e.stopPropagation();
        onClose();
      }}
    >
      <PanelEdge label={label} onWidth={setWidth} onReset={() => setWidth(null)} />
      <div className="dd-panel-head">
        <Stack style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <h2 id={titleId} ref={head} tabIndex={-1}>
            {title}
          </h2>
          {subtitle && <span>{subtitle}</span>}
        </Stack>
        {actions}
        <IconButton icon="close" label={`Close ${label.toLowerCase()}`} size={14} onPress={onClose} />
      </div>
      {/* Its scrollbar is its own, not the page's: marked, so the title bar's controls stay put as it comes and goes
          (scrollbar-inset.ts). */}
      <div ref={body} className="dd-panel-body" data-scrollbar-in-padding>
        {children}
      </div>
    </aside>
  );
}
