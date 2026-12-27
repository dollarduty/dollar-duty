// Brings the keyboard up for a field that opens once its page has slid in. iOS Safari raises the keyboard only for focus
// moved synchronously inside a tap, so the tap focuses a hidden primer (inside the sheet, which holds the focus), and the
// real field takes focus from the primer after the slide. Focus moves input to input, so the keyboard stays up.

/** How long a primer may wait for its field before it lets go, so a keyboard never stays up for nothing. */
const PRIMER_TIMEOUT = 1500;

let primer: HTMLInputElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Called from a tap: focuses a hidden primer inside `host` (the sheet), so the keyboard rises with the tap. */
export function primeKeyboard(host: Element | null) {
  if (!host) return;
  releaseKeyboard();
  const input = host.ownerDocument.createElement('input');
  input.type = 'search';
  input.setAttribute('enterkeyhint', 'done');
  input.setAttribute('aria-hidden', 'true');
  input.tabIndex = -1;
  // 16px, so iOS does not zoom the page to it.
  input.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px;border:0;padding:0';
  // Inside the sheet, not the page: the sheet is a modal dialog (everything outside it is inert), and a page that is not on
  // top is inert too, so only a child of the sheet keeps focus.
  host.appendChild(input);
  primer = input;
  input.focus({ preventScroll: true });
  timer = setTimeout(releaseKeyboard, PRIMER_TIMEOUT);
}

/** Moves focus from the primer to `field`, which keeps the keyboard up, then removes the primer. */
export function handOffKeyboard(field: HTMLElement) {
  field.focus({ preventScroll: true });
  releaseKeyboard();
}

/** Removes the primer. If it still had focus, the keyboard goes with it. */
export function releaseKeyboard() {
  clearTimeout(timer);
  timer = undefined;
  primer?.remove();
  primer = null;
}
