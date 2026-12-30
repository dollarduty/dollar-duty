// @vitest-environment happy-dom
// The Move card's category list and outside presses: the list flipped above its field whenever it
// was taller than the room below, covering the card's own amount; a press outside closed one card per press; and that
// press was swallowed, so selecting a row took three clicks. Now the list stays below while a few rows fit there, one
// press closes every card it lands outside of and still reaches what it landed on, and a closing card gives focus back
// to its opener only if the press didn't put it somewhere.
import { createElement, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { closedBy, Popover } from '../../src/desktop/kit/Popover';
import { focusBack, focusLost } from '../../src/desktop/ui/focus-back';
import { LIST_LEAST, listFlips } from '../../src/desktop/ui/CategoryPick';

let root: Root | null = null;
afterEach(() => {
  root?.unmount();
  root = null;
  document.body.innerHTML = '';
});

const frame = () => new Promise((r) => setTimeout(r, 30));

test('the list stays under its field while a few rows fit there, and flips only when they don’t', () => {
  expect(listFlips(143)).toBe(true);
  expect(listFlips(LIST_LEAST - 1)).toBe(true);
  expect(listFlips(LIST_LEAST)).toBe(false);
  expect(listFlips(353)).toBe(false);
});

test('a press closes every card above the one it lands in, but not a card whose opener it lands on', () => {
  const el = (parent?: HTMLElement) => (parent ?? document.body).appendChild(document.createElement('div'));
  const card = el();
  const listOpener = el(card);
  const list = el();
  const page = el();
  const open = [
    { el: card, trigger: () => null },
    { el: list, trigger: () => listOpener },
  ];
  expect(closedBy(open, page)).toEqual([1, 0]);
  expect(closedBy(open, card)).toEqual([1]);
  expect(closedBy(open, list)).toEqual([]);
  expect(closedBy(open, listOpener)).toEqual([]);
});

/** A page with a row outside, and a card with a list opened from it, both open. */
function Page({ log }: { log: string[] }) {
  const cardOpener = useRef<HTMLButtonElement>(null);
  const listOpener = useRef<HTMLButtonElement>(null);
  const [card, setCard] = useState(true);
  const [list, setList] = useState(true);
  return createElement(
    'div',
    null,
    createElement(
      'button',
      {
        type: 'button',
        id: 'row',
        onPointerDown: () => log.push('row pressed'),
        onClick: () => log.push('row clicked'),
      },
      'Row',
    ),
    createElement('button', { type: 'button', id: 'card-opener', ref: cardOpener }, 'Pill'),
    createElement(
      Popover,
      { triggerRef: cardOpener, isOpen: card, onOpenChange: setCard, className: 'card' },
      createElement('button', { type: 'button', id: 'list-opener', ref: listOpener }, 'To'),
      createElement(
        Popover,
        { triggerRef: listOpener, isOpen: list, onOpenChange: setList, className: 'list' },
        createElement('div', { id: 'option' }, 'G6'),
      ),
    ),
  );
}

function press(target: Element) {
  target.dispatchEvent(
    new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0 }),
  );
}

test('one press outside closes the list and its card, and the row still gets the press', async () => {
  const log: string[] = [];
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  flushSync(() => root?.render(createElement(Page, { log })));
  await frame();
  expect(document.querySelector('.card')).not.toBeNull();
  expect(document.querySelector('.list')).not.toBeNull();
  // A light card draws no layer over the page to catch presses.
  expect(document.querySelector('[data-testid="underlay"]')).toBeNull();

  press(document.getElementById('row') as HTMLElement);
  (document.getElementById('row') as HTMLElement).click();
  await frame();
  expect(document.querySelector('.list')).toBeNull();
  expect(document.querySelector('.card')).toBeNull();
  expect(log).toEqual(['row pressed', 'row clicked']);
});

test('a press inside the card closes only the list', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  flushSync(() => root?.render(createElement(Page, { log: [] })));
  await frame();
  press(document.querySelector('.card') as HTMLElement);
  await frame();
  expect(document.querySelector('.list')).toBeNull();
  expect(document.querySelector('.card')).not.toBeNull();
});

/** A button that only ever opens its card, as most do. */
function Opener() {
  const opener = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return createElement(
    'div',
    null,
    createElement('button', { type: 'button', id: 'opener', ref: opener, onClick: () => setOpen(true) }, 'Open'),
    createElement(
      Popover,
      { triggerRef: opener, isOpen: open, onOpenChange: setOpen, className: 'card' },
      createElement('div', null, 'Card'),
    ),
  );
}

test('a second press on the button that opened a card only closes it', async () => {
  const host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  flushSync(() => root?.render(createElement(Opener)));
  const opener = document.getElementById('opener') as HTMLElement;
  // A mouse's press and the click that follows it (detail 1; a keyboard's click has none).
  const mouse = async () => {
    press(opener);
    opener.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
    await frame();
  };
  await mouse();
  expect(document.querySelector('.card')).not.toBeNull();
  await mouse();
  expect(document.querySelector('.card')).toBeNull();
  // The press after that is its own again.
  await mouse();
  expect(document.querySelector('.card')).not.toBeNull();
});

test('a closing card gives focus back only when nothing else took it', async () => {
  const opener = document.body.appendChild(document.createElement('button'));
  const other = document.body.appendChild(document.createElement('button'));
  other.focus();
  expect(focusLost()).toBe(false);
  focusBack(() => opener);
  await frame();
  expect(document.activeElement).toBe(other);

  other.blur();
  expect(focusLost()).toBe(true);
  focusBack(() => opener);
  await frame();
  expect(document.activeElement).toBe(opener);
});
