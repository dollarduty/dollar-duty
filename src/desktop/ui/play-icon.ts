// A row's icon acts out what it stands for when the pointer comes to it: the search's lens turns, the reports' bars grow.
// Put `ref={playIcons}` on the box that holds the rows; kit.css ([data-play]) has the moves. It is marked here and not by
// :hover so that it always finishes: a pointer sweeping down the rows leaves each icon to come to rest by itself. Under
// Reduce Motion there are no moves, so the mark goes at once.

/** The rows whose icons play. */
const ROWS = '.dd-nav :is(a, button), .dd-side-search';

function play(icon: Element): void {
  if (icon.hasAttribute('data-play')) return;
  icon.setAttribute('data-play', '');
  const moves = icon.getAnimations?.({ subtree: true }) ?? [];
  // Settled, not all: a move cut short (the row goes, the sidebar folds) ends it too.
  void Promise.allSettled(moves.map((move) => move.finished)).then(() => icon.removeAttribute('data-play'));
}

/** A ref for a box of rows with icons. */
export function playIcons(box: HTMLElement | null): (() => void) | undefined {
  if (!box) return;
  const over = (e: PointerEvent) => {
    // A finger has no hover: it would play as the page changes.
    if (e.pointerType === 'touch') return;
    const row = (e.target as Element).closest(ROWS);
    // Moving about inside the row is not coming to it.
    if (!row || (e.relatedTarget instanceof Node && row.contains(e.relatedTarget))) return;
    const icon = row.querySelector('.k-icon');
    if (icon) play(icon);
  };
  box.addEventListener('pointerover', over);
  return () => box.removeEventListener('pointerover', over);
}
