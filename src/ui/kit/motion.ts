// Motion shared by the iOS components: the system spring, read from the CSS tokens so there is one source.

const springs: { calm?: string; bouncy?: string } = {};

/**
 * The spring easing as a CSS `linear()` curve, or a close cubic-bézier where `linear()` isn't supported. `bouncy` is the
 * one that overshoots a little, for a control let go (--ios-spring-bouncy).
 */
export function springEasing(bouncy = false): string {
  const which = bouncy ? 'bouncy' : 'calm';
  const known = springs[which];
  if (known) return known;
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(bouncy ? '--ios-spring-bouncy' : '--ios-spring')
    .trim();
  const easing =
    value && CSS.supports('transition-timing-function', value)
      ? value
      : bouncy
        ? 'cubic-bezier(0.3, 1.3, 0.5, 1)'
        : 'cubic-bezier(0.2, 0.9, 0.25, 1)';
  springs[which] = easing;
  return easing;
}

export function springDuration(): number {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 500;
}

/** Runs a compositor animation with the system spring. Resolves when it finishes or is cancelled. */
export function animateSpring(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions = {}): Animation {
  return el.animate(keyframes, { duration: springDuration(), easing: springEasing(), fill: 'both', ...options });
}

export function finished(animation: Animation): Promise<void> {
  return animation.finished.then(
    () => undefined,
    () => undefined,
  );
}
