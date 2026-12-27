import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { animateSpring, finished } from './motion';

/**
 * A panel that slides up from the bottom edge like the keyboard while `open`, and slides back down
 * before it is removed.
 */
export function SlideUp({
  open,
  className,
  elementRef,
  children,
}: {
  open: boolean;
  className?: string;
  /** Receives the panel element, e.g. to measure it. */
  elementRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(open);
  const inner = useRef<HTMLDivElement>(null);
  const ref = elementRef ?? inner;
  if (open && !shown) setShown(true);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      const a = animateSpring(el, [{ transform: 'translateY(100%)' }, { transform: 'none' }], { fill: 'none' });
      return () => a.cancel();
    }
    const a = animateSpring(el, [{ transform: 'none' }, { transform: 'translateY(105%)' }]);
    let cancelled = false;
    void finished(a).then(() => !cancelled && setShown(false));
    return () => {
      cancelled = true;
      a.cancel();
    };
  }, [open, shown]);

  return shown ? (
    <div ref={ref} className={className} aria-hidden={!open}>
      {children}
    </div>
  ) : null;
}
