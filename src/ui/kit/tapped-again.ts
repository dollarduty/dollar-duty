// The tab on show tapped again, which iOS's own apps take as "back to the start": each tab says what that is for it.
import { useEffect, useRef } from 'react';

/** Runs `then` each time `taps`, the shell's count of such taps, changes; never for the count a tab opens with. */
export function useTappedAgain(taps: number, then: () => void) {
  const seen = useRef(taps);
  useEffect(() => {
    if (taps === seen.current) return;
    seen.current = taps;
    then();
  }, [taps]);
}
