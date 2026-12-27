// @vitest-environment happy-dom
// The ✓ on the keyboard (the "done" key) closes the keyboard: Enter in a field that asks for "done" gives up its focus, and
// the keyboard goes with it. Fields that ask for another key, checkboxes, and a form's own fields (whose Enter submits the
// form) keep their focus.
import '../support/dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { currencyOf } from '../../src/engine/core/currency';
import { installDoneKey } from '../../src/ui/kit/keyboard-done';
import { openEntry } from '../support/entry-sheet';

const hosts: HTMLElement[] = [];
let open: Awaited<ReturnType<typeof openEntry>> | undefined;

afterEach(async () => {
  await open?.close();
  open = undefined;
  for (const host of hosts.splice(0)) host.remove();
});

/** Puts `html` on the page and returns its first field. */
function field(html: string) {
  const host = document.body.appendChild(document.createElement('div'));
  hosts.push(host);
  host.innerHTML = html;
  return host.querySelector<HTMLInputElement>('input')!;
}

function press(el: Element, init: KeyboardEventInit = { key: 'Enter' }) {
  el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

beforeAll(() => {
  // Installed twice, as the composition root may call installIos again: still one listener.
  installDoneKey();
  installDoneKey();
});

describe('the done key of the keyboard', () => {
  it('closes the keyboard from a field that asks for done', () => {
    const input = field('<input enterkeyhint="done" aria-label="Memo">');
    input.focus();
    press(input);
    expect(document.activeElement).not.toBe(input);
  });

  it('keeps the focus of a field that asks for another key', () => {
    const next = field('<input enterkeyhint="next" aria-label="Account Name">');
    next.focus();
    press(next);
    expect(document.activeElement).toBe(next);
  });

  it('keeps the focus of a field that asks for no key in particular', () => {
    const plain = field('<input aria-label="Plain">');
    plain.focus();
    press(plain);
    expect(document.activeElement).toBe(plain);
  });

  it('keeps the focus of a checkbox that asks for done', () => {
    const box = field('<input type="checkbox" enterkeyhint="done" aria-label="Cleared">');
    box.focus();
    press(box);
    expect(document.activeElement).toBe(box);
  });

  it('keeps the focus of a field in a form, whose Enter submits the form', () => {
    const search = field('<form><input type="search" enterkeyhint="done" aria-label="Search"></form>');
    search.focus();
    press(search);
    expect(document.activeElement).toBe(search);
  });

  it('keeps the focus while an input method is composing text', () => {
    const input = field('<input enterkeyhint="done" aria-label="Memo">');
    input.focus();
    press(input, { key: 'Enter', isComposing: true });
    expect(document.activeElement).toBe(input);
  });

  it('ignores keys other than Enter', () => {
    const input = field('<input enterkeyhint="done" aria-label="Memo">');
    input.focus();
    press(input, { key: 'a' });
    expect(document.activeElement).toBe(input);
  });

  it('blurs once, though it was installed twice', () => {
    const input = field('<input enterkeyhint="done" aria-label="Memo">');
    const blur = vi.spyOn(input, 'blur');
    input.focus();
    press(input);
    expect(blur).toHaveBeenCalledTimes(1);
  });
});

describe('the Memo field of the transaction sheet', () => {
  const lists = {
    accounts: [
      {
        id: 'CHK',
        name: 'Checking',
        onBudget: true,
        type: 'Checking',
        note: '',
        hidden: false,
        deletable: false,
        cleared: 0,
        uncleared: 0,
        balance: 0,
        reconciled: 0,
        lastReconciled: null,
        nextCheckNumber: 1,
        toReconcile: [],
        transactions: [],
        more: false,
      },
    ],
    categories: [],
    payees: [],
    currency: currencyOf('en_US', null, 'en_US'),
    months: [],
    today: '2026-10-22',
    newTransactionAccount: 'CHK',
  };

  it('closes the keyboard from its done key, and keeps what was typed', async () => {
    open = await openEntry(lists);
    const memo = open.host.querySelector<HTMLInputElement>('input[aria-label="Memo"]')!;
    memo.focus();
    await open.memo('coffee');
    press(memo);
    expect(document.activeElement).not.toBe(memo);
    expect(memo.value).toBe('coffee');
  });
});
