// A control's name, shown beside it on hover after a short wait and at once on keyboard focus (react-aria's
// TooltipTrigger), where a native title waits a second and never shows to the keyboard. The control keeps its own
// aria-label: the tooltip only shows what the name already says. kit.css draws it.
import type { DOMAttributes, ReactElement } from 'react';
import { Tooltip as AriaTooltip, Focusable, TooltipTrigger } from 'react-aria-components';

/** How long the pointer rests before the tip shows, in ms: long enough that passing over a row of icons shows none. */
const DELAY = 500;

export function Tooltip({
  text,
  children,
  placement = 'bottom',
  plain = false,
  off = false,
}: {
  text: string;
  children: ReactElement<DOMAttributes<Element>, string> | ReactElement;
  placement?: 'top' | 'bottom' | 'start' | 'end';
  /** The control is a plain link or button, not one of the kit's. */
  plain?: boolean;
  /** Shows none for now: the name is already on screen. */
  off?: boolean;
}) {
  return (
    <TooltipTrigger delay={DELAY} closeDelay={0} isDisabled={off}>
      {plain ? <Focusable>{children as ReactElement<DOMAttributes<Element>, string>}</Focusable> : children}
      <AriaTooltip placement={placement} offset={6} className="k-tooltip">
        {text}
      </AriaTooltip>
    </TooltipTrigger>
  );
}
