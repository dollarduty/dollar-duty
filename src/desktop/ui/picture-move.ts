// Moves part of the page by its picture: the page is laid out once in its new place, and the browser moves pictures of the
// old and the new there (a view transition). Laid out at every step instead, the budget's rows could not keep up.
import { flushSync } from 'react-dom';

let moves = 0;

/**
 * Draws `change` as one such move. <html> carries data-`name` until it ends, which the stylesheet reads for what moves and
 * how. A browser without view transitions just draws the change, and its own CSS transitions play.
 */
export function pictureMove(name: string, change: () => void): void {
  if (typeof document.startViewTransition !== 'function') {
    change();
    return;
  }
  const root = document.documentElement;
  // A second move ends the first early: only the last one's end takes the mark off.
  const id = `${++moves}`;
  root.dataset[name] = id;
  const move = document.startViewTransition(() => flushSync(change));
  const done = () => {
    if (root.dataset[name] === id) delete root.dataset[name];
  };
  move.ready.catch(() => {});
  move.finished.then(done, done);
}
