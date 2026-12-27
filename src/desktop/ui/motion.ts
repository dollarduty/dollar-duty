// The look's durations and easings (look.css) for motion played from script, so it keeps time with the CSS beside it and
// Reduce Motion, which shortens the durations there, shortens it too.
const look = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** One of the look's durations, in milliseconds: motionMs('--d-dur-move'). */
export function motionMs(name: string): number {
  const raw = look(name);
  const ms = raw.endsWith('ms') ? Number.parseFloat(raw) : Number.parseFloat(raw) * 1000;
  return Number.isFinite(ms) ? ms : 200;
}

/** One of the look's easings: motionEase('--d-ease-out'). */
export const motionEase = (name: string): string => look(name) || 'ease-out';
