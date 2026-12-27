// @vitest-environment happy-dom
// A browser that blocks site data or lacks an API Dollar Duty needs never leaves a blank screen: storage falls back to
// memory with a blocked flag, the entry check draws a plain unsupported-browser page, render errors land in the React
// error boundary, and a missing Web Locks problem says how to update instead of the generic load error.
import '../support/dom';
import { act, render } from '../support/render';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createBrowserEnv,
  createPhoneStorage,
  missingBrowserFeatures,
  renderUnsupportedBrowser,
} from '../../src/adapters/browser';
import { createBudgets } from '../../src/engine/budget/session';
import { problemOf } from '../../src/engine/budget/session/problem';
import { SyncUnsupportedError, UPGRADE_TEXT } from '../../src/engine/sync';
import { problemWords } from '../../src/engine/words/problem';
import { ErrorBoundary as DesktopErrorBoundary } from '../../src/desktop/app/ErrorBoundary';
import { Reading } from '../../src/desktop/app/Reading';
import { ErrorBoundary } from '../../src/ui/shell/error-boundary';
import { LoadError } from '../../src/ui/tabs/budget/load-error';

const denied = () => {
  throw new DOMException('The operation is insecure.', 'SecurityError');
};

const throwingStorage = { getItem: denied, setItem: denied, removeItem: denied };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('blocked site data', () => {
  it('falls back to memory when localStorage throws, and reports blocked', () => {
    const storage = createPhoneStorage(() => throwingStorage);
    expect(storage.blocked).toBe(false);
    expect(storage.getItem('dollar-duty.open')).toBeNull();
    expect(storage.blocked).toBe(true);
    storage.setItem('dollar-duty.open', '/YNAB/Demo Budget~D293CE43.ynab4');
    expect(storage.getItem('dollar-duty.open')).toBe('/YNAB/Demo Budget~D293CE43.ynab4');
    storage.removeItem('dollar-duty.open');
    expect(storage.getItem('dollar-duty.open')).toBeNull();
  });

  it('lets the browser env and budgets start, exposing the blocked flag on the phone', () => {
    vi.stubGlobal('localStorage', throwingStorage);
    const phone = createBrowserEnv();
    expect(phone.storageBlocked).toBe(false);
    phone.env.journal.setItem('probe', 'kept');
    expect(phone.env.journal.getItem('probe')).toBe('kept');
    expect(phone.storageBlocked).toBe(true);
    expect(() => createBudgets(phone.env)).not.toThrow();
  });
});

describe('unsupported browser', () => {
  it('names missing APIs in plain words and what to do', () => {
    const descriptor = Object.getOwnPropertyDescriptor(navigator, 'locks');
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
    vi.stubGlobal('ResizeObserver', undefined);
    try {
      const missing = missingBrowserFeatures();
      expect(missing).toEqual(expect.arrayContaining(['web-locks', 'resize-observer']));
      const host = document.createElement('div');
      renderUnsupportedBrowser(host, missing);
      expect(host.textContent).toContain('Web Locks');
      expect(host.textContent).toContain('ResizeObserver');
      expect(host.textContent).toContain(UPGRADE_TEXT);
    } finally {
      if (descriptor) Object.defineProperty(navigator, 'locks', descriptor);
    }
  });

  it('names blocked site data and tells the person to allow it or leave private browsing', () => {
    vi.stubGlobal('localStorage', throwingStorage);
    const missing = missingBrowserFeatures();
    expect(missing).toEqual(expect.arrayContaining(['site-data']));
    const host = document.createElement('div');
    renderUnsupportedBrowser(host, missing);
    expect(host.textContent).toContain('blocking site data');
    expect(host.textContent).toContain('Allow site data');
    expect(host.textContent).toContain('private browsing');
  });
});

describe('the error boundary', () => {
  const Boom = () => {
    throw new Error('boom');
  };

  it('shows Something went wrong, the message small, and a Reload button in the usual phone class', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    await act(() => render(createElement(ErrorBoundary, null, createElement(Boom)), host));
    expect(host.textContent).toContain('Something went wrong');
    expect(host.querySelector('p.small')?.textContent).toBe('boom');
    const reload = host.querySelector('button');
    expect(reload?.textContent).toBe('Reload');
    expect(reload?.className).toBe('ios-empty-button');
    expect(host.textContent).not.toMatch(/restore|reset/i);
  });

  it('desktop boundary says the same words with the desktop primary button', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const host = document.createElement('div');
    await act(() => render(createElement(DesktopErrorBoundary, null, createElement(Boom)), host));
    expect(host.textContent).toContain('Something went wrong');
    expect(host.textContent).toContain('boom');
    const reload = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Reload');
    expect(reload?.className).toContain('k-btn k-btn-primary');
    expect(host.textContent).not.toMatch(/restore|reset/i);
  });
});

describe('a sync without Web Locks', () => {
  const problem = problemOf(new SyncUnsupportedError(), true);

  it('is its own problem kind with the upgrade message', () => {
    expect(problem).toEqual({ kind: 'unsupported-browser', reason: expect.stringContaining(UPGRADE_TEXT) });
    expect(problemWords(problem)).toBe(
      "This browser can't sync safely: it has no Web Locks. Update to iOS 15.4 or later. Your entries are saved on this device.",
    );
  });

  it('shows that message in the phone LoadError, with no restore offer', async () => {
    const Restore = vi.fn(async () => null);
    const host = document.createElement('div');
    await act(() =>
      render(createElement(LoadError, { budget: { backups: async () => [], restoreLatest: Restore }, problem }), host),
    );
    expect(host.textContent).toBe(problemWords(problem));
    expect(host.querySelector('button')).toBeNull();
  });

  it('shows that message in desktop Reading instead of the generic reading note', async () => {
    const host = document.createElement('div');
    await act(() => render(createElement(Reading, { onSwitch: () => {}, problem }), host));
    expect(host.textContent).toBe(problemWords(problem));
  });
});

describe('a full storage', () => {
  it('still counts as usable, so the app opens with the changes kept on this device', async () => {
    const { localStorageUsable } = await import('../../src/adapters/browser/support');
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    try {
      expect(localStorageUsable()).toBe(true);
    } finally {
      setItem.mockRestore();
    }
  });
});
