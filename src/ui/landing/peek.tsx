// The agent looking over the top of the app's picture in the hero. He is not part of the background: he hangs on the
// picture itself (landing.css), so he stays on its edge at any width, whatever the words above do to the page. His shapes
// come from the background's own generator (npm run hero); his fingers are here, as they reach over the edge at y = 0.
import { useId } from 'react';
import shapes from '../../assets/landing/peek.json';

const FINGERS = [-34, -28.5, -23, 17, 22.5, 28];

export function Peek() {
  const edge = useId();
  return (
    <svg className="landing-peek" viewBox="-39 -54 78 60" aria-hidden="true">
      <clipPath id={edge}>
        <path d="M-39-54h78V0h-78z" />
      </clipPath>
      <g clipPath={`url(#${edge})`}>
        <path className="landing-peek-body" d={shapes.body} />
        <path className="landing-peek-face" d={shapes.face} />
        <path className="landing-peek-hat" d={shapes.hat} />
      </g>
      {FINGERS.map((x) => (
        <rect key={x} className="landing-peek-body" x={x} y={-5} width={5.5} height={10} rx={2.6} />
      ))}
    </svg>
  );
}
