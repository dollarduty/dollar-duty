// @vitest-environment happy-dom
// A sidebar icon plays when the pointer comes to its row (src/desktop/ui/play-icon.ts), finishes though the pointer has
// left, and is left as it was. happy-dom runs no CSS animation, so each move is a stand-in the test finishes or cuts short.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { playIcons } from '../../src/desktop/ui/play-icon';

let stop: (() => void) | undefined;
let moves: { finish: () => void; cut: () => void }[];
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const playing = (row: string) => $(row).querySelector('.k-icon')?.hasAttribute('data-play');

function point(to: string, from: string | null = null, pointerType = 'mouse') {
  const e = new Event('pointerover', { bubbles: true });
  Object.assign(e, { pointerType });
  Object.defineProperty(e, 'relatedTarget', { value: from && $(from) });
  $(to).dispatchEvent(e);
}
const settle = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  moves = [];
  document.body.innerHTML = `<nav id="box"><div class="dd-nav">
    <a id="a"><svg class="k-icon"></svg><span id="a-name">Budget</span></a>
    <a id="b"><svg class="k-icon"></svg></a></div>
    <button id="other"><svg class="k-icon"></svg></button></nav>`;
  for (const icon of document.querySelectorAll('.k-icon'))
    Object.assign(icon, {
      getAnimations: () => {
        const finished = new Promise<void>((finish, cut) => moves.push({ finish, cut: () => cut(new Error('cut')) }));
        return [{ finished }];
      },
    });
  stop = playIcons($('box'));
});
afterEach(() => stop?.());

describe('a sidebar icon under the pointer', () => {
  it('plays to its end though the pointer has gone on to the next row', async () => {
    point('a');
    point('b', 'a');
    await settle();
    expect([playing('a'), playing('b')]).toEqual([true, true]);
    moves[0].finish();
    await settle();
    expect([playing('a'), playing('b')]).toEqual([false, true]);
  });

  it('does not start again while it plays, or as the pointer moves about in its row', async () => {
    point('a');
    point('a');
    expect(moves).toHaveLength(1);
    moves[0].finish();
    await settle();
    point('a-name', 'a');
    expect(playing('a')).toBe(false);
    point('a');
    expect(playing('a')).toBe(true);
  });

  it('is put back when its move is cut short', async () => {
    point('a');
    moves[0].cut();
    await settle();
    expect(playing('a')).toBe(false);
  });

  it('stays still for a finger, and for a button that is not a page', () => {
    point('a', null, 'touch');
    point('other');
    expect(moves).toHaveLength(0);
  });
});
