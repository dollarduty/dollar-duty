// A control's name, shown beside it on hover after a short wait and at once on keyboard focus (react-aria's
// TooltipTrigger), where a native title waits a second and never shows to the keyboard. The control keeps its own
// aria-label: the tooltip only shows what the name already says. kit.css draws it.
import type { ReactElement } from 'react';
import { Tooltip as AriaTooltip, TooltipTrigger } from 'react-aria-components';

/** How long the pointer rests before the tip shows, in ms: long enough that passing over a row of icons shows none. */
const DELAY = 500;

export function Tooltip({
  text,
  children,
  placement = 'bottom',
}: {
  text: string;
  children: ReactElement;
  placement?: 'top' | 'bottom' | 'start' | 'end';
}) {
  return (
    <TooltipTrigger delay={DELAY} closeDelay={0}>
      {children}
      <AriaTooltip placement={placement} offset={6} className="k-tooltip">
        {text}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
