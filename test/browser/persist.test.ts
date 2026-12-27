// @vitest-environment happy-dom
// Asking the browser to keep this phone's storage. The budget says when there is work to keep (its `durable`); the
// browser only asks the platform, once for each ask.
import '../support/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBrowserEnv } from '../../src/adapters/browser';
import { requestPersistence } from '../../src/adapters/browser/persist';

describe('the browser asks for persistent storage', () => {
  let persist: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { ...globalThis.navigator, storage: { persist, persisted: async () => false } });
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('asks the platform when the budget says there is work to keep', async () => {
    const { env } = createBrowserEnv();
    env.durable();
    await vi.waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
  });

  it('says whether the platform kept the storage', async () => {
    expect(await requestPersistence()).toBe(true);
  });
});
