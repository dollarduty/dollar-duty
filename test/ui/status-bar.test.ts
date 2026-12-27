// @vitest-environment happy-dom
// The status bar color is written only by the iOS layer, from the look's base color and the number of sheets up. These
// tests pin the sequence that used to lose the color: a sheet is up, the look changes, the sheet closes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installStatusBar } from '../../src/ui/kit/status-bar';
import { defineSheet } from '../../src/ui/kit/sheet';
import { THEME_COLOR } from '../../src/ui/shell/appearance';
import { startAppearance } from '../../src/ui/shell/appearance';
import { MemoryIO } from '../../src/engine/sync';
import { Origin } from '../support/origin';

const sheetOpen = (doc: Document) => doc.dispatchEvent(new Event('ios-sheet-open'));
const sheetClose = (doc: Document) => doc.dispatchEvent(new Event('ios-sheet-close'));

/** A page of its own, with a theme-color meta, so each test's status bar listens to nothing but its own. */
function page(): Document {
  const doc = document.implementation.createHTMLDocument('');
  doc.head.innerHTML = '<meta name="theme-color" content="#000000" />';
  return doc;
}

const metaOf = (doc: Document) => doc.querySelector('meta[name="theme-color"]')!.getAttribute('content');

describe('the status bar color', () => {
  let doc: Document;
  let bar: { set(color: string): void };
  const meta = () => metaOf(doc);

  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
    doc = page();
    bar = installStatusBar(doc);
  });

  it('is the look\'s color when no sheet is up', () => {
    bar.set('#f1e6cf');
    expect(meta()).toBe('#f1e6cf');
  });

  it('a look changed while a sheet is up comes back as the new look when it closes', () => {
    const settings = new Origin(new MemoryIO()).settings;
    settings.appearance.set('light');
    startAppearance(settings, bar.set);
    sheetOpen(doc);
    expect(meta()).not.toBe(THEME_COLOR.light);

    settings.appearance.set('dark');
    sheetClose(doc);
    expect(meta()).toBe(THEME_COLOR.dark);
  });

  it('stays darkened until the last of two nested sheets closes', () => {
    bar.set('#f1e6cf');
    sheetOpen(doc);
    sheetOpen(doc);
    sheetClose(doc);
    expect(meta()).not.toBe('#f1e6cf');
    sheetClose(doc);
    expect(meta()).toBe('#f1e6cf');
  });

  it('a close with no open sheet does not go negative', () => {
    bar.set('#17263c');
    sheetClose(doc);
    sheetOpen(doc);
    sheetClose(doc);
    expect(meta()).toBe('#17263c');
  });

  it('installed on the page, it writes the look\'s color to the theme-color meta', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000" />';
    const bar = installStatusBar(document);
    bar.set('#f1e6cf');
    expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe('#f1e6cf');
  });

  it('two opens and one close stay darkened; the second close brings the base back', () => {
    bar.set('#f1e6cf');
    sheetOpen(doc);
    sheetOpen(doc);
    sheetClose(doc);
    expect(meta()).not.toBe('#f1e6cf');
    sheetClose(doc);
    expect(meta()).toBe('#f1e6cf');
  });

  it('two instances do not share state: each paints its own last color and its own sheets', () => {
    const otherDoc = page();
    const other = installStatusBar(otherDoc);
    bar.set('#111111');
    other.set('#222222');
    expect(meta()).toBe('#111111');
    expect(metaOf(otherDoc)).toBe('#222222');

    sheetOpen(doc);
    expect(meta()).not.toBe('#111111');
    expect(metaOf(otherDoc)).toBe('#222222');
  });
});

describe('the sheet announces itself on its document', () => {
  beforeEach(() => defineSheet());
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('mounting an ios-sheet dispatches ios-sheet-open on document; removing it dispatches ios-sheet-close', () => {
    const opened = vi.fn();
    const closed = vi.fn();
    document.addEventListener('ios-sheet-open', opened);
    document.addEventListener('ios-sheet-close', closed);
    try {
      const sheet = document.createElement('ios-sheet');
      document.body.append(sheet);
      expect(opened).toHaveBeenCalledTimes(1);
      expect(closed).not.toHaveBeenCalled();

      sheet.remove();
      expect(closed).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('ios-sheet-open', opened);
      document.removeEventListener('ios-sheet-close', closed);
    }
  });
});
