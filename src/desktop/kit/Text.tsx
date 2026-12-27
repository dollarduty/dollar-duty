// Text and layout: a span in one of the desktop's text tones, a paragraph, and Stack, a flex box (a column unless `row`)
// whose children can shrink, which is what most of the desktop's layout is.
import { type CSSProperties, forwardRef, type HTMLAttributes } from 'react';

export type Tone = 'primary' | 'secondary' | 'muted' | 'error' | 'positive';

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

export function Text({ tone, className, ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span {...props} className={join(tone && `k-tone-${tone}`, className) || undefined} />;
}

export function Paragraph({ tone, className, ...props }: HTMLAttributes<HTMLParagraphElement> & { tone?: Tone }) {
  return <p {...props} className={join('k-p', tone && `k-tone-${tone}`, className)} />;
}

export type StackProps = HTMLAttributes<HTMLDivElement> & {
  row?: boolean;
  gap?: number;
  align?: CSSProperties['alignItems'];
  justify?: CSSProperties['justifyContent'];
};

export const Stack = forwardRef<HTMLDivElement, StackProps>(function Stack(
  { row, gap, align, justify, className, style, ...props },
  ref,
) {
  const layout =
    gap !== undefined || align || justify ? { gap, alignItems: align, justifyContent: justify, ...style } : style;
  return <div ref={ref} {...props} className={join('k-stack', row && 'k-row', className)} style={layout} />;
});
