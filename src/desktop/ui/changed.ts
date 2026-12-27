import { useEffect, useRef, useState } from 'react';

/**
 * Whether a figure (or a row, by a text of what it shows) has just changed in place, as 'a' or 'b' for a data-changed attribute (budget.css): the two swap on
 * each change, so a change while the last one's mark still fades starts it again. `identity` is what the figure is
 * (a category's month): when that changes, as on moving to another month, nothing is marked, since the figure did not
 * change, the place did. Nothing is marked on first showing either.
 */
export function useChanged(value: number | string, identity: string): 'a' | 'b' | undefined {
  const last = useRef({ value, identity });
  const [mark, setMark] = useState<'a' | 'b' | undefined>(undefined);
  useEffect(() => {
    const was = last.current;
    last.current = { value, identity };
    if (was.identity !== identity) setMark(undefined);
    else if (was.value !== value) setMark((m) => (m === 'a' ? 'b' : 'a'));
  }, [value, identity]);
  return mark;
}
