import { useCallback, useState } from 'react';

/**
 * State that belongs to `identity` (a category's month): under another identity it is `initial` again. For a cell that
 * stays in the page as the months step under it (CategoryTable), so a figure being typed or a form opened on one month is
 * never carried to another, where it would budget or move the money in the wrong one. A setter kept from an earlier
 * identity changes nothing.
 */
export function useStateOf<T>(identity: string, initial: T): [T, (next: T) => void] {
  const [kept, setKept] = useState({ identity, value: initial });
  const [now, setNow] = useState(identity);
  if (now !== identity) {
    setNow(identity);
    setKept({ identity, value: initial });
  }
  const set = useCallback(
    (next: T) => setKept((was) => (was.identity === identity ? { identity, value: next } : was)),
    [identity],
  );
  return [kept.identity === identity ? kept.value : initial, set];
}
