// What an earlier version of the app left on this phone: removed without a word when nothing in it was unsent; otherwise
// kept, and the shell asks the person to discard it.
import { clearEarlier, earlierUnsent } from './journal';
import type { KeyValue } from '../../kv';

/** How many of the earlier version's changes wait unsent, and how to discard them. Clears an empty leftover at once. */
export function createEarlier(journal: KeyValue, emit: (at: null) => void) {
  let count = earlierUnsent(journal);
  if (count === 0) clearEarlier(journal);
  return {
    count: () => count,
    discard() {
      clearEarlier(journal);
      count = 0;
      emit(null);
    },
  };
}
