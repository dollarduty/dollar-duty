// The phone's back button, for an app that is one page. With nothing of ours in the history, Back leaves the app from
// wherever the person is. So a few entries of the same page are kept in front of it: each press takes one off, and what
// it does is up to `press` (close what is on top, or go to the first tab). The person's next touch puts them back.
//
// They are added only on a touch or a key: Chrome skips entries a page adds by itself ("history manipulation
// intervention"), so Back would still leave. There are several, as two presses may come with no touch between them.
//
// The app never traps anyone. Asked to leave, it stands on its own first entry, where Back is the system's again.
// iPhones have no back button, and there the entries would only make the edge swipe slide in a picture of the same page,
// so they are left alone.

/** The entries kept in front: more than anything stacks up between two touches. */
const AHEAD = 5;
const KEY = 'ddBack';

export type Press = () => 'stay' | 'leave';

/** Watches the back button. `rearm` puts the entries back once an offer to leave has gone unanswered. */
export function watchBackButton(press: Press): { rearm: () => void; stop: () => void } {
  const at = () => Number((history.state as Record<string, unknown> | null)?.[KEY] ?? 0);
  let place = at();
  /** Standing on the first entry because the person was asked whether to leave: no entries until that is settled. */
  let leaving = false;
  const arm = () => {
    if (leaving) return;
    for (let i = at() + 1; i <= AHEAD; i++) history.pushState({ ...(history.state ?? {}), [KEY]: i }, '');
    place = at();
  };
  const onPop = () => {
    const was = place;
    place = at();
    // Forward, or our own step to the first entry.
    if (place >= was || leaving) return;
    if (press() === 'stay') {
      if (place === 0) arm();
      return;
    }
    leaving = true;
    if (place > 0) history.go(-place);
  };
  const rearm = () => {
    leaving = false;
    arm();
  };
  document.addEventListener('pointerup', arm, { capture: true });
  document.addEventListener('keydown', arm, { capture: true });
  window.addEventListener('popstate', onPop);
  return {
    rearm,
    stop: () => {
      document.removeEventListener('pointerup', arm, { capture: true });
      document.removeEventListener('keydown', arm, { capture: true });
      window.removeEventListener('popstate', onPop);
    },
  };
}

/** Whether this device's Back is worth watching: any but an iPhone or iPad. */
export const hasBackButton = ({
  userAgent,
  maxTouchPoints,
}: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator) =>
  !(/iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1));
