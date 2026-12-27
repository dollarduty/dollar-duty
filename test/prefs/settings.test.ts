// @vitest-environment happy-dom
// The settings and the look kept on this phone (src/engine/prefs), over the page's own localStorage: what they save, what they
// read back on a new page load, and what they keep when the phone cannot save.
import '../support/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettings } from '../../src/engine/prefs';
import { readTabChoices, TAB_CHOICES } from '../../src/ui/tabs/budget/tab-choices';

const TAB_KEY = 'dollar-duty.budget-tab';
const APPEARANCE = 'dollar-duty.appearance';

/** The phone's settings as a fresh page load sees them: a new store, reading localStorage on each call. */
const phone = () => createSettings(localStorage, { prefix: 'dollar-duty.', defaultAppKey: '' });
/** The Budget tab's section of those settings, as a fresh page load sees it. */
const tabChoices = () => phone().section(TAB_CHOICES.name, TAB_CHOICES.defaults);

describe('the settings kept on this phone', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('starts with the Budget tab as the app opens it and no group folded away', () => {
    expect(tabChoices().get()).toEqual({ bars: true, hideAmounts: false, filter: 'all', collapsed: [] });
  });
  it('keeps a change to the Budget tab and to the folded groups across a page load', () => {
    tabChoices().set({ bars: true, hideAmounts: false, filter: 'overspent', collapsed: ['Bills'] });
    expect(tabChoices().get()).toEqual({ bars: true, hideAmounts: false, filter: 'overspent', collapsed: ['Bills'] });
  });
  it('fills in what a partly saved Budget tab leaves out', () => {
    localStorage.setItem(TAB_KEY, JSON.stringify({ bars: true }));
    expect(tabChoices().get()).toEqual({ bars: true, hideAmounts: false, filter: 'all', collapsed: [] });
  });
  it('treats folded groups that are not a list as none', () => {
    localStorage.setItem(TAB_KEY, JSON.stringify({ collapsed: 'Bills' }));
    expect(readTabChoices(tabChoices().get()).collapsed).toEqual([]);
  });
  it('starts with the app key it is given, and keeps one that is typed', () => {
    expect(createSettings(localStorage, { prefix: 'dollar-duty.', defaultAppKey: 'built-in' }).prefs.get().appKey).toBe(
      'built-in',
    );
    phone().prefs.set({ appKey: 'typed' });
    expect(phone().prefs.get().appKey).toBe('typed');
  });
  it('keeps the settings of a demo under its own prefix, apart from the real ones', () => {
    createSettings(localStorage, { prefix: 'dollar-duty.demo.', defaultAppKey: '' }).prefs.set({ haptics: false });
    expect(phone().prefs.get().haptics).toBe(true);
    expect(localStorage.getItem('dollar-duty.demo.settings')).toContain('"haptics":false');
  });
});

describe('a section of settings a screen keeps for itself', () => {
  const defaults = { a: 1, b: 'y' };
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('gives the defaults when nothing is saved', () => {
    expect(phone().section('x', defaults).get()).toEqual({ a: 1, b: 'y' });
  });
  it('keeps a set under its own name, under the prefix, and reads it back on a new page load', () => {
    phone().section('x', defaults).set({ a: 2, b: 'z' });
    expect(localStorage.getItem('dollar-duty.x')).toContain('"a":2');
    expect(phone().section('x', defaults).get()).toEqual({ a: 2, b: 'z' });
  });
  it('drops a saved key the defaults do not have', () => {
    localStorage.setItem('dollar-duty.x', JSON.stringify({ a: 5, old: true }));
    expect(phone().section('x', defaults).get()).toEqual({ a: 5, b: 'y' });
  });
  it('gives the defaults when what is saved cannot be parsed', () => {
    localStorage.setItem('dollar-duty.x', '{not json');
    expect(phone().section('x', defaults).get()).toEqual(defaults);
  });
  it('does not throw when the phone cannot save', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('private mode');
    });
    expect(() => phone().section('x', defaults).set({ a: 3, b: 'q' })).not.toThrow();
  });
});

describe('the appearance the phone keeps', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('treats anything unknown that was saved as "system"', () => {
    localStorage.setItem(APPEARANCE, 'sepia');
    expect(phone().appearance.get()).toBe('system');
  });
  it('reads back a saved light or dark choice', () => {
    localStorage.setItem(APPEARANCE, 'dark');
    expect(phone().appearance.get()).toBe('dark');
  });
  it('saves a choice, removes it for "system", and tells its listeners each time', () => {
    const store = phone().appearance;
    const heard = vi.fn();
    const stop = store.subscribe(heard);
    store.set('dark');
    expect(localStorage.getItem(APPEARANCE)).toBe('dark');
    store.set('system');
    expect(localStorage.getItem(APPEARANCE)).toBeNull();
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
    store.set('light');
    expect(heard).toHaveBeenCalledTimes(2);
  });
  it('keeps the choice when the phone cannot save it', () => {
    const store = phone().appearance;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('private mode');
    });
    store.set('light');
    expect(store.get()).toBe('light');
  });
});
