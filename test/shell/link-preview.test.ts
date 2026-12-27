// What a link to dollarduty.org shows when it is shared: whoever makes the preview reads the page's head without
// running its scripts, so each page anyone can be sent to carries the tags itself.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { HOST } from '../../src/engine/prefs/site';
import { serviceWorker } from '../../build/service-worker';

// The landing page (/, /demo), the desktop's page (/budget, /demo/budget, …), the docs and the privacy page.
const PAGES = ['index.html', 'desktop/index.html', 'docs.html', 'privacy.html'];
const ROOT = resolve(__dirname, '../..');

// A window of its own, not the test's environment: the offline worker's plugin below reads public/ from a file: address.
const parser = new new Window().DOMParser();
const head = (page: string) => parser.parseFromString(readFileSync(resolve(ROOT, page), 'utf8'), 'text/html').head;

/** The content of the page's one meta tag of this name or property. */
function meta(page: string, key: string): string {
  const found = head(page).querySelectorAll(`meta[name="${key}"], meta[property="${key}"]`);
  expect(found.length, `${page}: ${key}`).toBe(1);
  return found[0].getAttribute('content')?.trim() ?? '';
}

/** A PNG's or JPEG's width and height, from its header. */
function sizeOf(file: Buffer): { width: number; height: number } {
  if (file.subarray(1, 4).toString() === 'PNG') return { width: file.readUInt32BE(16), height: file.readUInt32BE(20) };
  expect(file.readUInt16BE(0), 'a PNG or a JPEG').toBe(0xffd8);
  // A JPEG is a run of segments, each with its length; a start-of-frame one (C0 to C2) holds the size.
  for (let at = 2; at < file.length; at += 2 + file.readUInt16BE(at + 2))
    if (file[at + 1] >= 0xc0 && file[at + 1] <= 0xc2)
      return { width: file.readUInt16BE(at + 7), height: file.readUInt16BE(at + 5) };
  throw new Error('no size in the JPEG');
}

describe('a shared link has a preview', () => {
  for (const page of PAGES) {
    it(`${page} names itself, says what it is and shows a picture`, () => {
      for (const key of ['description', 'og:title', 'og:description', 'og:type', 'og:site_name', 'og:image:alt'])
        expect(meta(page, key), `${page}: ${key}`).not.toBe('');
      expect(meta(page, 'twitter:card')).toBe('summary_large_image');

      const image = new URL(meta(page, 'og:image'));
      expect(image.origin).toBe(`https://${HOST}`);
      const file = resolve(ROOT, `public${image.pathname}`);
      expect(existsSync(file), `public${image.pathname}`).toBe(true);
      expect({
        width: Number(meta(page, 'og:image:width')),
        height: Number(meta(page, 'og:image:height')),
      }).toEqual(sizeOf(readFileSync(file)));
    });
  }

  it('leaves the picture out of the offline cache, which no phone needs it in', () => {
    let sw = '';
    const plugin = serviceWorker() as unknown as {
      generateBundle(this: unknown, options: unknown, bundle: unknown): void;
    };
    plugin.generateBundle.call({ emitFile: (f: { source: string }) => (sw = f.source) }, {}, {});
    // public/'s own files are kept, so an empty build still lists them.
    expect(sw).toContain('"./favicon.svg"');
    expect(sw).not.toContain(new URL(meta('index.html', 'og:image')).pathname);
  });
});
