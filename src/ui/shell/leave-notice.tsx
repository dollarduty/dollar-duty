// The phone's back button (back-button.ts), and what the first tab says when there is nothing left to close: one press
// asks, a second leaves.
import { useEffect, useRef, useState } from 'react';
import { goBack } from '../kit';
import { hasBackButton, watchBackButton } from './back-button';
import { ToastClose } from './toast-close';

/** How long the question stays: long enough to read and press again. */
export const LEAVE_MS = 3000;

/** `home` goes to the first tab, and is false when it is already on show. */
export function LeaveNotice({ home }: { home: () => boolean }) {
  const [asking, setAsking] = useState(false);
  const latest = useRef(home);
  latest.current = home;
  const button = useRef<ReturnType<typeof watchBackButton> | null>(null);
  useEffect(() => {
    if (!hasBackButton()) return;
    const watched = watchBackButton(() => {
      if (goBack() || latest.current()) return 'stay';
      setAsking(true);
      return 'leave';
    });
    button.current = watched;
    return watched.stop;
  }, []);
  // Unanswered, or answered with a touch: the person is staying, and Back is ours again.
  useEffect(() => {
    if (!asking) return;
    const stay = () => {
      setAsking(false);
      button.current?.rearm();
    };
    const timer = window.setTimeout(stay, LEAVE_MS);
    document.addEventListener('pointerup', stay, { capture: true });
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerup', stay, { capture: true });
    };
  }, [asking]);
  return (
    <div className="toast-region" role="status">
      {asking && (
        <div className="toast">
          <span className="toast-words">Press Back again to leave</span>
          <span className="toast-buttons">
            <ToastClose onClose={() => setAsking(false)} />
          </span>
        </div>
      )}
    </div>
  );
}
