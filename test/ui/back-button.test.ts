// @vitest-environment happy-dom
// Back on the phone closes what is on top, one thing a press, and only asks to leave once nothing is open.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../support/dom';
import { goBack, onBack } from '../../src/ui/kit/back';
import { installIos, type IosNavStack, type IosSheet } from '../../src/ui/kit';
import { hasBackButton, watchBackButton } from '../../src/ui/shell/back-button';

/** A history as a browser keeps one: entries, a place among them, and a popstate for each move. */
function fakeHistory() {
  let entries: unknown[] = [null];
  let at = 0;
  let left = false;
  const move = (by: number) => {
    if (at + by < 0) left = true;
    else {
      at += by;
      window.dispatchEvent(new Event('popstate'));
    }
  };
  const fake = {
    get state() {
      return entries[at];
    },
    pushState: (s: unknown) => {
      entries = [...entries.slice(0, at + 1), s];
      at++;
    },
    go: move,
  };
  Object.defineProperty(globalThis, 'history', { configurable: true, value: fake });
  return { back: () => move(-1), left: () => left };
}

const real = globalThis.history;
let phone: ReturnType<typeof fakeHistory>;
let button: ReturnType<typeof watchBackButton> | null = null;
const touch = () => document.dispatchEvent(new Event('pointerup'));
beforeEach(() => {
  phone = fakeHistory();
  installIos();
});
afterEach(() => {
  button?.stop();
  button = null;
  document.body.replaceChildren();
  Object.defineProperty(globalThis, 'history', { configurable: true, value: real });
});

describe('the back button', () => {
  it('stays in the app while there is something to close, press after press', () => {
    let open = 7;
    button = watchBackButton(() => (open-- > 0 ? 'stay' : 'leave'));
    touch();
    for (let i = 0; i < 7; i++) phone.back();
    expect(open).toBe(0);
    expect(phone.left()).toBe(false);
  });

  it('asks once at the first screen, and the next press leaves', () => {
    let asked = 0;
    button = watchBackButton(() => {
      asked++;
      return 'leave';
    });
    touch();
    phone.back();
    expect([asked, phone.left()]).toEqual([1, false]);
    phone.back();
    expect([asked, phone.left()]).toEqual([1, true]);
  });

  it('asks again after an offer to leave went unanswered', () => {
    let asked = 0;
    button = watchBackButton(() => {
      asked++;
      return 'leave';
    });
    touch();
    phone.back();
    button.rearm();
    phone.back();
    expect([asked, phone.left()]).toEqual([2, false]);
  });

  it('leaves an iPhone’s edge swipe alone, in Safari and from the home screen', () => {
    const iphone =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
    expect(hasBackButton({ userAgent: iphone, maxTouchPoints: 5 })).toBe(false);
    expect(hasBackButton({ userAgent: `${iphone} Safari/604.1`, maxTouchPoints: 5 })).toBe(false);
    expect(
      hasBackButton({
        userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile Safari/537.36',
        maxTouchPoints: 5,
      }),
    ).toBe(true);
  });
});

describe('what Back closes', () => {
  it('the last thing opened first', () => {
    const closed: string[] = [];
    const offs = ['menu', 'sheet'].map((name) => {
      const off = onBack(() => {
        closed.push(name);
        off();
      });
      return off;
    });
    expect([goBack(), goBack(), goBack()]).toEqual([true, true, false]);
    expect(closed).toEqual(['sheet', 'menu']);
    for (const off of offs) off();
  });

  it('a page pushed in a sheet, then the sheet', () => {
    const sheet = document.createElement('ios-sheet') as IosSheet;
    const nav = document.createElement('ios-nav-stack') as IosNavStack;
    const pages = [document.createElement('ios-page'), document.createElement('ios-page')];
    nav.append(...pages);
    const went: string[] = [];
    nav.addEventListener('pop', () => {
      went.push('page');
      nav.remove();
    });
    sheet.addEventListener('closed', () => went.push('sheet'));
    document.body.append(sheet);
    sheet.append(nav);
    goBack();
    expect(went).toEqual(['page']);
    goBack();
    expect(went).toEqual(['page', 'sheet']);
    expect(goBack()).toBe(false);
  });
});
