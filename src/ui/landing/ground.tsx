// What lies behind the words of one part of the page: a dashed trail wandering down beside them, small things about money
// along it, and a faint tint behind every other part. Each part has its own piece, from halfway to the part above to
// halfway to the one below, so a part that grows or wraps moves its own and no other's (src/styles/landing/ground.css).
import type { CSSProperties } from 'react';

const FILES = import.meta.glob<string>('../../assets/landing/trail/*.svg', {
  eager: true,
  import: 'default',
  query: '?url',
});
const mask = (name: string) => {
  const url = FILES[`../../assets/landing/trail/${name}.svg`];
  if (!url) throw new Error(`landing: src/assets/landing/trail/${name}.svg is missing`);
  return `url(${JSON.stringify(url)})`;
};

export type GroundOf = 'features' | 'flows' | 'private' | 'questions' | 'reports' | 'start';
/** The windows a piece is drawn for. The stylesheet takes the one that fits, and only that one is fetched. */
const SIZES = ['phone', 'tablet', '1280', '1512', '1920'];

/** The first thing in its part, which must be `position: relative`. */
export const Ground = ({ of, tint }: { of: GroundOf; tint?: boolean }) => (
  <div
    className="landing-ground"
    data-of={of}
    data-tint={tint || undefined}
    aria-hidden="true"
    style={Object.fromEntries(SIZES.map((size) => [`--trail-${size}`, mask(`${of}-${size}`)])) as CSSProperties}
  />
);
