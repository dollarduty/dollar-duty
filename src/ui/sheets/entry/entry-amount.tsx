// The top of the entry sheet: the amount, and whether it is spending, an inflow or a transfer.
import { onPad, padText, typedSum } from '../../../engine/edit';
import { canBeTransfer, isPayment, type Kind } from './entry-form';
import { KindIcon } from './entry-rows';
import { PaymentHint } from './payment-hint';
import type { Entry } from './use-entry';

const KINDS: { kind: Kind; label: string; icon: string }[] = [
  { kind: 'out', label: 'Spending', icon: 'M8 12h8' },
  { kind: 'in', label: 'Inflow', icon: 'M8 12h8M12 8v8' },
  { kind: 'transfer', label: 'Transfer', icon: 'M7 9.5h10l-2.5-2.5M17 14.5H7l2.5 2.5' },
];

export function EntryAmount({ entry }: { entry: Entry }) {
  const { lists, original, payment, form, dispatch } = entry;
  const { kind, amountText, padOpen } = form;
  const money = lists.currency;
  // Show the sum while typing one ("100+20"), otherwise the amount with grouping and all its decimals.
  const shownAmount = /[-+×÷]/.test(amountText) ? padText(amountText, money) : money.plain(Number(amountText || 0));
  // biome-ignore lint/style/noNonNullAssertion: KINDS lists every kind
  const kindInfo = KINDS.find((k) => k.kind === kind)!;
  return (
    <>
      <div className={`entry-amount ${kind}`}>
        <button
          type="button"
          className={`big-amount ${padOpen ? 'editing' : ''} ${amountText === '' ? 'blank' : ''}`}
          disabled={Boolean(original?.splitLine)}
          onClick={() => dispatch({ type: 'editAmount' })}
          aria-label={`Amount, ${kind === 'transfer' ? '' : kind === 'out' ? 'minus ' : 'plus '}${/[-+×÷]/.test(amountText) ? shownAmount : money.format(Number(amountText || 0))}`}
        >
          {kind !== 'transfer' && <span className="sign">{kind === 'out' ? '−' : '+'}</span>}
          {money.look.placement === 'before' && <span className="currency">{money.symbol}</span>}
          {/* Hide Amounts blurs it as any figure, except while it is being typed. */}
          <span className={padOpen ? 'digits' : 'digits money'}>{shownAmount}</span>
          {padOpen && <span className="caret-bar" />}
          {money.look.placement === 'after' && <span className="currency">{money.symbol}</span>}
        </button>
        <label className={`kind-toggle ${original?.transferAccountId ? 'fixed' : ''}`} data-press>
          <KindIcon path={kindInfo.icon} />
          <span>{kindInfo.label}</span>
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
            <path
              d="M8 9l4-4 4 4M8 15l4 4 4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {/* iOS's own menu. An existing transfer stays a transfer, and an existing transaction cannot become one. */}
          <select
            className="ios-overlay-select"
            aria-label="Transaction type"
            value={kind}
            disabled={Boolean(original?.transferAccountId)}
            onFocus={() => dispatch({ type: 'pad', open: false })}
            onChange={(e) => dispatch({ type: 'kind', kind: e.currentTarget.value as Kind })}
          >
            {KINDS.filter((k) => k.kind !== 'transfer' || canBeTransfer(original)).map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {payment && isPayment(form, payment) && (
        <PaymentHint
          payment={payment}
          amount={typedSum(amountText, onPad(money))}
          currency={money}
          onPick={(n) => dispatch({ type: 'amount', text: String(n) })}
        />
      )}
    </>
  );
}
