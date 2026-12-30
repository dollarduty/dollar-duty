// Buttons: normal is a card-coloured chip with a hairline, danger is that chip with red words, primary is the accent,
// bare sits on whatever is under it and only shows itself under the pointer. react-aria's Button, so press, focus and
// disabled behave alike with mouse, keyboard and touch. kit.css draws them.
import { type ComponentPropsWithoutRef, forwardRef } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { Icon, type IconName } from './icons';

export type ButtonVariant = 'normal' | 'primary' | 'bare' | 'danger';

type AriaProps = ComponentPropsWithoutRef<typeof AriaButton>;
// react-aria passes the global DOM attributes through (filterDOMProps global), a tooltip's title among them; its types leave it out.
export type ButtonProps = Omit<AriaProps, 'className'> & {
  variant?: ButtonVariant;
  className?: string;
  title?: string;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'normal', className, ...props },
  ref,
) {
  return <AriaButton ref={ref} {...props} className={`k-btn k-btn-${variant}${className ? ` ${className}` : ''}`} />;
});

/** A bare button that is only an icon: its name is for screen readers and the tooltip. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, 'children' | 'aria-label'> & { icon: IconName; label: string; size?: number }
>(function IconButton({ icon, label, size = 14, variant = 'bare', className, ...props }, ref) {
  return (
    <Button
      ref={ref}
      variant={variant}
      aria-label={label}
      className={`k-icon-btn${className ? ` ${className}` : ''}`}
      {...props}
    >
      <Icon name={icon} size={size} />
    </Button>
  );
});
