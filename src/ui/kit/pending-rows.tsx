// A list's rows while the budget is read and nothing is known of them yet: grey bars of a row's shape, which shimmer
// after 300 ms (styles/shell/pending.css), and the words a screen reader says instead.
const WIDTHS = ['58%', '42%', '66%', '38%', '52%', '46%', '61%', '35%'];

export function PendingRows({ count = 8 }: { count?: number }) {
  return (
    <>
      <div className="pending-skeleton ios-group" aria-hidden="true">
        {WIDTHS.slice(0, count).map((w) => (
          <div key={w} className="ios-row pending-row">
            <span className="pending-lines">
              <span className="pending-bone" style={{ width: w }} />
              <span className="pending-bone small" style={{ width: '30%' }} />
            </span>
            <span className="pending-bone" style={{ width: '4.5em' }} />
          </div>
        ))}
      </div>
      <p className="pending-said" role="status">
        Loading your budget…
      </p>
    </>
  );
}
