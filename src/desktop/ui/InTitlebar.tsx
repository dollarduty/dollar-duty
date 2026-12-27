// What a page draws in the title bar's room for it (Titlebar's slot, TITLEBAR_PAGE_SLOT), found once both are drawn:
// the budget's month strip sits there, as macOS Calendar's Today and arrows do. Pages reach the slot only through this.
import { type ReactNode, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { TITLEBAR_PAGE_SLOT } from './commands';

export function InTitlebar({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setSlot(document.getElementById(TITLEBAR_PAGE_SLOT)), []);
  return slot ? createPortal(children, slot) : null;
}
