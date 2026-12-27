// The warning for changes an earlier version of the app left on this phone and never sent. This version cannot send
// them, so the person is asked to enter them again by hand, if they still matter, and then to discard the old ones.
export function EarlierWarning({ count, onDiscard }: { count: number; onDiscard: () => void }) {
  return (
    <div className="earlier-warning" role="alertdialog" aria-labelledby="earlier-title" aria-describedby="earlier-body">
      <div className="earlier-card">
        <h2 id="earlier-title">Changes from an older version</h2>
        <p id="earlier-body">
          {count === 1 ? 'One change' : `${count} changes`} from an older version of Dollar Duty never reached YNAB4,
          and this version can’t send {count === 1 ? 'it' : 'them'}. If{' '}
          {count === 1 ? 'it still matters' : 'they still matter'}, enter {count === 1 ? 'it' : 'them'} again by hand,
          then discard the old ones.
        </p>
        <button type="button" className="primary" onClick={onDiscard}>
          Discard the old changes
        </button>
      </div>
    </div>
  );
}
