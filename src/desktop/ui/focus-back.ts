// After a card or an inline field closes, the keyboard goes back to the control that opened it, a frame later (once
// what held focus is gone). Unless the person already put it somewhere: a press outside a card closes it and lands on a
// row or another cell's figure, whose own card would lose focus to the old opener (and close at once).

/** Whether nothing holds focus: the page itself does, as it does when a focused element is removed. */
export const focusLost = (doc: Document = document) => doc.activeElement === null || doc.activeElement === doc.body;

/**
 * Next frame, focus what `to` gives, if focus was lost meanwhile. For a control in the budget table's pinned header, pass
 * `preventScroll`: a focus that scrolls takes it for hidden there, and moves the table up each time.
 */
export function focusBack(to: () => HTMLElement | null | undefined, options?: FocusOptions) {
  requestAnimationFrame(() => {
    if (focusLost()) to()?.focus(options);
  });
}
