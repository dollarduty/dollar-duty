// One reading of a failed sync or listing as a Problem, for every place that catches one.
import { ChooseDeviceError, StoreFailure, SyncUnsupportedError, UnreadableBudgetError } from '../../sync';
import type { Problem } from './types';

/** The error's message, for a problem that only has words. */
export const reason = (e: unknown) => String((e as Error)?.message ?? e);

/** What failed: offline first, then the kind the store gave, else the error's own message. */
export function problemOf(e: unknown, online: boolean): Problem {
  if (!online) return { kind: 'offline' };
  if (e instanceof StoreFailure) return { kind: e.kind, detail: e.detail };
  if (e instanceof ChooseDeviceError) return { kind: 'choose-device', devices: e.devices };
  if (e instanceof UnreadableBudgetError) return { kind: 'unreadable', reason: reason(e) };
  if (e instanceof SyncUnsupportedError) return { kind: 'unsupported-browser', reason: reason(e) };
  return { kind: 'failed', reason: reason(e) };
}
