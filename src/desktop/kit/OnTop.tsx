// A panel drawn over the page at a fixed spot (a cell's popover), so a scrolling frame or table never clips it. The one
// way a desktop screen outside kit and ui reaches react-dom's portal.
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** `into` keeps it inside an open dialog, so the dialog's focus trap and outside-click still count it as its own. */
export function OnTop({ children, into }: { children: ReactNode; into?: HTMLElement | null }) {
  return createPortal(children, into ?? document.body);
}
