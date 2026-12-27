// The register's cleared column, one drawing for every row that has it: YNAB's "C", outlined until cleared and filled
// once cleared, and a padlock once reconciled (locked). A row, the new-transaction row and the column's heading all
// draw it here, so they never disagree.
import { Icon } from '../kit';

export function ClearedMark({
  cleared,
  reconciled = false,
  onToggle,
  heading = false,
}: {
  cleared: boolean;
  reconciled?: boolean;
  onToggle?: () => void;
  heading?: boolean;
}) {
  // The column's heading names the column: the outlined C in the heading's grey, never a state's fill, so it does not
  // read as one more cleared transaction.
  if (heading)
    return (
      <span className="dd-cleared" role="img" aria-label="Cleared" title="Cleared">
        C
      </span>
    );
  if (reconciled)
    return (
      <span className="dd-cleared locked" role="img" aria-label="Reconciled" title="Reconciled">
        <Icon name="lock" size={17} />
      </span>
    );
  if (!onToggle)
    return (
      <span
        className={cleared ? 'dd-cleared on' : 'dd-cleared'}
        role="img"
        aria-label={cleared ? 'Cleared' : 'Uncleared'}
      >
        C
      </span>
    );
  return (
    <button
      type="button"
      className={cleared ? 'dd-cleared on' : 'dd-cleared'}
      aria-label="Cleared"
      aria-pressed={cleared}
      title={cleared ? 'Cleared' : 'Uncleared'}
      onClick={onToggle}
    >
      C
    </button>
  );
}
