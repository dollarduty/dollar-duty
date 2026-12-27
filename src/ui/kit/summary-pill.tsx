// The figure each tab leads with, in the place and shape of Budget's Available to Budget pill: green when the money
// is there, red when it is short, and a plain card when it is neither good nor bad news (what was spent).
import { FitText } from './fit-text-box';

export function SummaryPill({ amount, label, tone }: { amount: string; label: string; tone: 'pos' | 'neg' | 'zero' }) {
  return (
    <div className={`atb summary-pill ${tone}`}>
      <span className="atb-money">
        <FitText className="atb-amount" full={amount} whole={null} label={amount} />
      </span>
      <span className="atb-label">{label}</span>
    </div>
  );
}
