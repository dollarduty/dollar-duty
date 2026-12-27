// @vitest-environment happy-dom
// The other view, offered when the window crosses 512px while a page is open (src/views/view-offer.ts): shown only
// while the device would now get the other view, never with a choice kept (test/shell/view-choice.test.ts holds that
// rule), and its Switch waits while an edit is open, so a page load never loses what is being typed.
import '../support/dom';
import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Device } from '../../src/engine/prefs/device';
import { SITE } from '../../src/engine/prefs/site';
import type { View } from '../../src/engine/prefs/view';
import { DeviceProvider } from '../../src/ui/context';
import { editOpen, useHoldsEdit } from '../../src/views/view-offer';
import { ViewOfferBar } from '../../src/ui/shell/view-offer-bar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The window: what the device would now be offered, and the listeners the line's media query has. */
let offered: View | null = null;
const crossed = new Set<() => void>();
const realMatchMedia = globalThis.matchMedia;

beforeEach(() => {
  offered = null;
  crossed.clear();
  globalThis.matchMedia = ((query: string) =>
    /min-width/.test(query)
      ? {
          matches: false,
          addEventListener: (_: string, f: () => void) => crossed.add(f),
          removeEventListener: (_: string, f: () => void) => crossed.delete(f),
        }
      : realMatchMedia(query)) as typeof matchMedia;
});

let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  globalThis.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
});

/** The window crosses the line: the device would now be offered `view`. */
function cross(view: View | null): void {
  offered = view;
  act(() => {
    for (const f of crossed) f();
  });
}

function mount(children: ReactNode) {
  const device = {
    view: { get: () => 'phone', choose: vi.fn(), offer: (here: View) => (offered === here ? null : offered) },
    site: SITE,
  } as unknown as Device;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(createElement(DeviceProvider, { value: device }, children)));
  return device;
}

const bar = () => document.querySelector('.view-offer');
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) as
    | HTMLButtonElement
    | undefined;

describe('the offer on the phone view', () => {
  it('shows only while the device would now get the desktop, and goes when the window narrows again', () => {
    mount(createElement(ViewOfferBar));
    expect(bar()).toBeNull();
    cross('desktop');
    expect(bar()?.textContent).toContain('room for the desktop view');
    cross(null);
    expect(bar()).toBeNull();
  });

  it('switches to the desktop on this site, keeping no choice', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...location, pathname: '/', search: '', assign });
    const device = mount(createElement(ViewOfferBar));
    cross('desktop');
    act(() => button('Desktop view')?.click());
    expect(assign).toHaveBeenCalledWith('/budget');
    expect(device.view.choose).not.toHaveBeenCalled();
  });

  it('its close button puts it away until the window crosses back and again', () => {
    mount(createElement(ViewOfferBar));
    cross('desktop');
    act(() => button('Close')?.click());
    expect(bar()).toBeNull();
    cross(null);
    cross('desktop');
    expect(bar()).not.toBeNull();
  });

  it('waits while a field is being typed in, and lets the person switch once it is left', async () => {
    mount(createElement(ViewOfferBar));
    const field = document.createElement('input');
    document.body.append(field);
    await act(async () => cross('desktop'));
    act(() => field.focus());
    expect(button('Desktop view')?.disabled).toBe(true);
    expect(bar()?.textContent).toContain('Finish what you are editing');
    act(() => field.blur());
    expect(button('Desktop view')?.disabled).toBe(false);
    // The bar watches the page for a dialog coming or going; let it see the field go.
    await act(async () => field.remove());
  });
});

describe('the offer as a bar', () => {
  const root = document.documentElement;
  const room = () => root.style.getPropertyValue('--offer-room');

  it('gives the page its height as room while it is there, and takes it back when closed', () => {
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    mount(createElement(ViewOfferBar));
    expect(room()).toBe('');
    cross('desktop');
    expect(room()).toBe('52px');
    expect(root.dataset.viewOffer).toBe('');
    act(() => button('Close')?.click());
    expect(room()).toBe('');
    expect(root.dataset.viewOffer).toBeUndefined();
    vi.restoreAllMocks();
  });

  it('stays, out of use, until it has slid away', async () => {
    let done = () => {};
    const finished = new Promise<void>((resolve) => {
      done = resolve;
    });
    mount(createElement(ViewOfferBar));
    cross('desktop');
    (bar() as HTMLElement).getAnimations = () => [{ finished } as unknown as Animation];
    act(() => button('Close')?.click());
    expect(bar()?.hasAttribute('inert')).toBe(true);
    expect(room()).toBe('');
    await act(async () => done());
    expect(bar()).toBeNull();
  });

  it('comes back whole when the window crosses again while it slides away', async () => {
    let done = () => {};
    const finished = new Promise<void>((resolve) => {
      done = resolve;
    });
    mount(createElement(ViewOfferBar));
    cross('desktop');
    (bar() as HTMLElement).getAnimations = () => [{ finished } as unknown as Animation];
    cross(null);
    cross('desktop');
    await act(async () => done());
    expect(bar()?.hasAttribute('inert')).toBe(false);
  });
});

describe('an open edit', () => {
  it('is a field being typed in, not a checkbox or a button', () => {
    const fields = ['input', 'textarea', 'select'].map((t) => document.createElement(t));
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' });
    const plain = document.createElement('button');
    document.body.append(...fields, checkbox, plain);
    for (const f of fields) {
      f.focus();
      expect(editOpen(document), f.tagName).toBe(true);
    }
    for (const f of [checkbox, plain]) {
      f.focus();
      expect(editOpen(document), f.tagName).toBe(false);
    }
    for (const f of [...fields, checkbox, plain]) f.remove();
  });

  it('is a dialog showing', () => {
    expect(editOpen(document)).toBe(false);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    expect(editOpen(document)).toBe(true);
    dialog.remove();
    expect(editOpen(document)).toBe(false);
  });

  it('is a row held open, until it is saved or dropped', () => {
    function Row({ open }: { open: boolean }) {
      useHoldsEdit(open);
      return null;
    }
    mount(createElement(Row, { open: true }));
    expect(editOpen(document)).toBe(true);
    act(() => root?.render(createElement(Row, { open: false })));
    expect(editOpen(document)).toBe(false);
    act(() => root?.render(createElement(Row, { open: true })));
    expect(editOpen(document)).toBe(true);
    act(() => root?.unmount());
    root = null;
    expect(editOpen(document)).toBe(false);
  });
});
