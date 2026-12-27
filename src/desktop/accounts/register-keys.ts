// The register's keys on the window (model/register-keys.ts reads each one): what the page and its selection answer.
import { type RegisterCommand, registerKey } from '../model/register-keys';

/** Whether a key goes to a field being typed in (a text box, a list, a picker), not to the register. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLInputElement)
    return target.type !== 'checkbox' && target.type !== 'radio' && target.type !== 'button';
  return target.matches(
    'textarea, select, [contenteditable=""], [contenteditable="true"], [role="combobox"], [role="textbox"]',
  );
}

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/**
 * Listens for the register's keys on the window and hands each command to `run`, which says whether it took it. A key
 * is left alone while a dialog, menu or popover is open, as YNAB 4's register ignores keys under a modal window.
 * Returns the way to stop listening.
 */
export function registerKeys(run: (c: RegisterCommand) => boolean): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (
      e.defaultPrevented ||
      e.repeat ||
      document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
    )
      return;
    const c = registerKey(e, MAC, typingIn(e.target));
    // Enter on a button or link is that button's own; only on the page or a row's box is it the register's.
    if (c === 'edit' && e.key === 'Enter' && e.target !== document.body && !(e.target instanceof HTMLInputElement))
      return;
    if (c && run(c)) e.preventDefault();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
}
