// What Back closes: a phone's back button takes away whatever is on top, as Android's own apps do. Everything that opens
// over a screen (a menu, a sheet, a page pushed on a stack, the number pad) lists itself here while it is up, and one
// press closes the last of them. The button itself is watched by the shell (shell/back-button.ts).
import { useEffect, useRef } from 'react';

const layers: { close: () => void }[] = [];

/** Lists something as open, on top of what already is; returns how to take it off the list. */
export function onBack(close: () => void): () => void {
  const layer = { close };
  layers.push(layer);
  return () => {
    const at = layers.indexOf(layer);
    if (at >= 0) layers.splice(at, 1);
  };
}

/** Closes what is on top. False when nothing is open. */
export function goBack(): boolean {
  const top = layers.at(-1);
  top?.close();
  return top !== undefined;
}

/** Lists a component's panel while it is `open`. */
export function useBack(open: boolean, close: () => void) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => (open ? onBack(() => latest.current()) : undefined), [open]);
}
