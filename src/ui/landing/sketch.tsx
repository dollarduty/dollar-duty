// A drawing of what the words beside it say: a person doing it where it is something you do, a thing where it is something
// you get, and none where the words or the app's own screen are enough. Drawn by the hero's generator (npm run hero,
// tools/hero/scenes.ts) as symbols in one file; the lines take the colour of the words, and the orange stays orange.
import sheet from '../../assets/landing/sketches.svg?no-inline';

export type SketchName = 'ahead' | 'cover' | 'devices' | 'fill' | 'groceries' | 'months' | 'moving' | 'numbers' | 'private' | 'reports' | 'scheduled' | 'target' | 'trail' | 'undo';

export const Sketch = ({ of }: { of: SketchName }) => (
  <svg className="landing-sketch" viewBox="0 0 108 108" aria-hidden="true">
    <use href={`${sheet}#${of}`} />
  </svg>
);
