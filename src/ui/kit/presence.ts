// A popover that plays its exit before it leaves the page.

import { useEffect, useState } from 'react';
import { springDuration } from './motion';

/** How long a closing popover stays for its exit: the `.closing` animations in budget-tab.css run this long. */
const EXIT_MS = 200;

/**
 * Whether a popover that `open` turns on and off is still in the page, and whether it is `closing` now. It stays through
 * its exit, which is at once for a person who asks for less motion.
 */
export function usePresence(open: boolean): { shown: boolean; closing: boolean } {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useEffect(() => {
    if (open || !shown) return;
    const timer = window.setTimeout(() => setShown(false), springDuration() === 1 ? 0 : EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, shown]);
  return { shown, closing: shown && !open };
}
