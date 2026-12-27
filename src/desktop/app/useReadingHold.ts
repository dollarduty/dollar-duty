// Keeps the placeholder (Reading.tsx) up a moment longer over a budget that arrives just after it appeared, so it
// never flashes for a few frames: once shown it stays LEAST_SHOWN_MS (model/reading-skeleton.ts). A read that finished
// before the placeholder showed is not held, and neither is one that was slow.
import { useLayoutEffect, useRef, useState } from 'react';
import { holdFor } from '../model/reading-skeleton';

/** True while the budget has been read but the placeholder should still show. */
export function useReadingHold(loaded: boolean): boolean {
  const since = useRef<number | null>(null);
  if (!loaded && since.current === null) since.current = performance.now();
  const [held, setHeld] = useState(false);
  // A layout effect, so the held page is never painted for a frame first.
  useLayoutEffect(() => {
    if (!loaded) {
      setHeld(false);
      return;
    }
    const began = since.current;
    since.current = null;
    if (began === null) return;
    const left = holdFor(performance.now() - began);
    if (left <= 0) return;
    setHeld(true);
    const t = setTimeout(() => setHeld(false), left);
    return () => clearTimeout(t);
  }, [loaded]);
  return loaded && held;
}
