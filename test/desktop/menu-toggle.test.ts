// @vitest-environment happy-dom
// The menus that are always on screen (the budget's name, Help, the account): a second press on what opened one shuts
// it. The press shut it as one outside its card, and the click that followed opened it again. Made-up data only.
import { act } from '../support/render';
import { click, closePage, openPage, settle } from '../support/desktop-page';
import { createElement, Fragment } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccountMenu } from '../../src/desktop/app/AccountMenu';
import { BudgetName } from '../../src/desktop/app/BudgetMenu';
import { HelpMenu } from '../../src/desktop/app/HelpMenu';

const ENTITIES = [
  {
    entityType: 'account',
    entityId: 'CHK',
    accountName: 'Checking',
    accountType: 'Checking',
    onBudget: true,
    sortableIndex: 0,
  },
];

let host: HTMLElement;
beforeEach(async () => {
  const nothing = () => {};
  host = await openPage(
    ENTITIES,
    createElement(
      Fragment,
      null,
      createElement(BudgetName, { name: 'Demo', onSwitch: nothing, onImport: nothing, onNew: nothing }),
      createElement(HelpMenu, { page: 'budget' }),
      createElement(AccountMenu, { onSignOut: nothing }),
    ),
  );
});
afterEach(closePage);

/** A mouse's press as a browser sends it, so what closes a card on a press outside it sees one. */
async function mousePress(el: Element) {
  const at = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse', button: 0, width: 1, height: 1 };
  await act(() => el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pressure: 0.5, detail: 1 })));
  await act(() => el.dispatchEvent(new PointerEvent('pointerup', { ...at, detail: 1 })));
  await click(el, { detail: 1 });
  await settle();
}

describe('pressed again, what opened a menu shuts it', () => {
  it.each([
    ['the budget’s name', '.dd-budget-name'],
    ['Help', 'button[aria-label="Help"]'],
    ['the account', '.dd-account'],
  ])('%s', async (_, selector) => {
    const trigger = host.querySelector(selector)!;
    await mousePress(trigger);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    await mousePress(trigger);
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
