// The inspector's cards' parts: a labelled figure, and a card's heading.
import type { ReactNode } from 'react';
import { Icon, type IconName } from '../kit';
import { Money } from '../ui/Money';

export function Line({
  label,
  amount,
  strong = false,
  colored = false,
}: {
  label: string;
  amount: number;
  strong?: boolean;
  colored?: boolean;
}) {
  return (
    <div className="dd-insp-line" data-strong={strong || undefined}>
      <span>{label}</span>
      <Money amount={amount} symbol colored={colored} />
    </div>
  );
}

/** A card's heading with a small glyph before it, as YNAB's inspector cards have (its Auto-Assign's lightning). */
export function CardTitle({ icon, children }: { icon: IconName; children: ReactNode }) {
  return (
    <h3>
      <Icon name={icon} size={12} />
      <span>{children}</span>
    </h3>
  );
}
