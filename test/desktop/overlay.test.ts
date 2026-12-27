// The installed window's title bar overlay (src/desktop/app/overlay.ts): the room the window's controls take at each
// side, as the page's CSS reads it, kept up to date as the window changes, and gone when the overlay is switched off.
import { expect, test } from 'vitest';
import { startOverlay, type WindowControlsOverlay } from '../../src/desktop/app/overlay';

function fakeRoot() {
  const props = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const root = {
    dataset,
    style: { setProperty: (k: string, v: string) => props.set(k, v), removeProperty: (k: string) => props.delete(k) },
  };
  return { root: root as unknown as HTMLElement, props, dataset };
}

function fakeOverlay(rect: { x: number; width: number; height: number }, visible = true) {
  const wco = Object.assign(new EventTarget(), { visible, rect, getTitlebarAreaRect: () => wco.rect });
  return wco;
}

test('a Mac window: the traffic lights take the left, nothing the right', () => {
  const { root, props, dataset } = fakeRoot();
  startOverlay(root, fakeOverlay({ x: 78, width: 1362, height: 33 }) as WindowControlsOverlay, () => 1440);
  expect('overlay' in dataset).toBe(true);
  expect(Object.fromEntries(props)).toEqual({
    '--dd-bar-left': '78px',
    '--dd-bar-right': '0px',
    '--dd-bar-height': '33px',
  });
});

test('switched off from the window, the page is a plain page again; on again, it follows the new geometry', () => {
  const { root, props, dataset } = fakeRoot();
  const wco = fakeOverlay({ x: 0, width: 1302, height: 32 });
  let width = 1440;
  startOverlay(root, wco as WindowControlsOverlay, () => width);
  expect(props.get('--dd-bar-right')).toBe('138px');
  wco.visible = false;
  wco.dispatchEvent(new Event('geometrychange'));
  expect('overlay' in dataset).toBe(false);
  expect(props.size).toBe(0);
  wco.visible = true;
  width = 1000;
  wco.rect = { x: 0, width: 862, height: 32 };
  wco.dispatchEvent(new Event('geometrychange'));
  expect(props.get('--dd-bar-right')).toBe('138px');
  expect('overlay' in dataset).toBe(true);
});

test('a browser tab, or Safari: no overlay API, nothing changes', () => {
  const { root, props, dataset } = fakeRoot();
  startOverlay(root, undefined, () => 1440);
  expect(props.size).toBe(0);
  expect(Object.keys(dataset)).toEqual([]);
});
