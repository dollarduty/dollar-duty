// The ✓ on the keyboard (the "done" key) closes the keyboard. iOS sends it to the field as an Enter keydown, and a field
// outside a form does nothing with that, so the focus stays and the keyboard stays up. One listener on the document blurs
// any field that asks for "done" on Enter, so every such field gets it without a handler of its own.

/** Input types that take no text, so their Enter is not the keyboard's done key. */
const NO_TEXT = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image']);

let installed = false;

/** Installs the listener once; calling it again changes nothing. Called from `installIos`. */
export function installDoneKey() {
  if (installed || typeof document === 'undefined') return;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    const el = e.target;
    if (!(el instanceof HTMLInputElement) || NO_TEXT.has(el.type)) return;
    if (el.getAttribute('enterkeyhint') !== 'done') return;
    // A field in a form keeps its Enter: it submits the form (the search fields), and the form's submit takes the focus away.
    if (el.closest('form')) return;
    el.blur();
  });
  installed = true;
}
