// The phone's screens in a test: React 19 roots with Preact's old shape, `render(node, container)` to draw or redraw
// into a container and `render(null, container)` to take it down, so a test reads as it did. As Preact's did, it draws
// at once (React's own root draws later); wrap it in `act` (below) to have the effects it starts run too.
import { act as reactAct, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

// React only flushes inside act() when it is told it runs in a test.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots = new WeakMap<Element | DocumentFragment, Root>();

export function render(node: ReactNode, container: Element | DocumentFragment): void {
  let root = roots.get(container);
  if (node === null) {
    root?.unmount();
    roots.delete(container);
    return;
  }
  if (!root) {
    root = createRoot(container);
    roots.set(container, root);
  }
  // At once, as Preact drew: a test (or a helper) that renders and then reads the page finds it drawn.
  flushSync(() => root?.render(node));
}

/**
 * React's act, always awaited: the update and every effect it starts are flushed before the promise settles, as
 * Preact's act did. (React's own returns nothing for a callback that returns nothing.)
 */
export function act(callback: () => unknown): Promise<void> {
  return reactAct(async () => {
    await callback();
  });
}
