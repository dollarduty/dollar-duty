// Import from Bank in this browser: its localStorage and its network. The demo has the same one.
import { type BankImport, createBankImport } from '../../engine/bank';

/**
 * localStorage itself, not createPhoneStorage's copy in memory: a setup token works once, so a browser that won't keep
 * the connection must say so.
 */
function ownStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const browserBank = (): BankImport =>
  createBankImport({ store: ownStorage(), fetch: (url, init) => globalThis.fetch(url, init), clock: Date.now });
