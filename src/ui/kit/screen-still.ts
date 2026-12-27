// Work that can wait until the screen has stopped moving: drawing it earlier would hold up the first frame of a tab's
// slide (shell/tab-slide.ts), and drawing it during the slide would make it stutter.

/** The slide under way, or null. */
let moving: Promise<unknown> | null = null;

/** The screen moves until `done` settles. */
export function screenMoves(done: Promise<unknown>): void {
  const end = () => {
    if (moving === done) moving = null;
  };
  moving = done;
  done.then(end, end);
}

/** Runs `work` once the screen is still and has drawn a frame. Returns a cancel. */
export function whenStill(work: () => void): () => void {
  let live = true;
  let frame = 0;
  let timer = 0;
  const wait = () => {
    if (!live) return;
    // A tap during a slide starts the next one, so what is moving is asked again each time.
    if (moving) {
      moving.then(wait, wait);
      return;
    }
    // A timer from inside the frame runs after that frame is drawn.
    frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => live && (moving ? wait() : work()));
    });
  };
  wait();
  return () => {
    live = false;
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}
