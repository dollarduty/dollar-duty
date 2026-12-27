// The real clock, as the tests read it when a fixture needs today. A test that needs another day sets the origin's clock.
import { dayAt } from '../../src/engine/budget/model';

/** Today on this machine's clock, "yyyy-mm-dd". */
export const thisDay = (): string => dayAt(Date.now());

/** This month on this machine's clock, "yyyy-mm". */
export const thisMonth = (): string => thisDay().slice(0, 7);
