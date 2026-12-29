// The inspector's cards' parts: a labelled figure, and a card's heading.
import { type ReactNode, useState } from 'react';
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

/** The cards folded, by name, kept in this browser as the sidebar's and the schedules' folds are. */
const FOLDED = 'dd.desktop.inspectorFolded';
const readFolded = (): string[] => {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(FOLDED) ?? '[]');
    return Array.isArray(kept) ? kept.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
};

/**
 * A card under a heading that folds it. `name` says which it is, to a screen reader and to what is kept. `headless`, it
 * has no heading and nothing to fold, so it shows what it holds; given one while it shows, it stays open.
 */
export function FoldCard({
  name,
  icon,
  title = name,
  headless = false,
  children,
}: {
  name: string;
  icon: IconName;
  title?: ReactNode;
  headless?: boolean;
  children: ReactNode;
}) {
  const [folded, setFolded] = useState(() => !headless && readFolded().includes(name));
  // A folded card whose heading goes (its note removed) has no way to unfold: it opens.
  if (headless && folded) setFolded(false);
  const fold = () => {
    const next = !folded;
    setFolded(next);
    try {
      const others = readFolded().filter((k) => k !== name);
      localStorage.setItem(FOLDED, JSON.stringify(next ? [...others, name] : others));
    } catch {
      // Folded until the page reloads.
    }
  };
  return (
    <section className="dd-insp-card" aria-label={name} data-folded={folded || undefined}>
      {!headless && (
        <h3>
          <button type="button" className="dd-insp-fold k-layer" aria-expanded={!folded} onClick={fold}>
            <Icon name={icon} size={12} />
            <span>{title}</span>
            <Icon name="caret" size={8} className="dd-insp-caret" />
          </button>
        </h3>
      )}
      {!folded && children}
    </section>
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
