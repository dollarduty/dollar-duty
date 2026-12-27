// Under the new-transaction row: why it can't be added or when it will be, and its buttons.
import { useView } from '../data/context';
import { amountText, typedAmount } from '../../engine/edit';
import { PaymentHint } from './PaymentHint';
import { registerColumns } from './SplitLines';
import { Button, Stack } from '../kit';
import { NO_CHECK_NUMBER, waitsUntil } from '../../engine/words/one-time';
import type { NewTransactionState } from './use-new-transaction';

export function NewTransactionFoot({
  at,
  all,
  onClose,
}: {
  at: NewTransactionState;
  all: boolean;
  onClose: () => void;
}) {
  const { currency } = useView();
  const { row, setRow, setEditing, columns, problem, hint, once, press, save, escapes } = at;
  return (
    <tr {...escapes} style={{ backgroundColor: 'var(--d-selected)' }}>
      <td colSpan={registerColumns(all, columns)} style={{ height: 40 }}>
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}>
          {problem ? (
            <span style={{ color: 'var(--d-neg-fg)', marginRight: 'auto' }}>{problem}</span>
          ) : hint ? (
            <PaymentHint
              payment={hint}
              amount={row.inflow.trim() ? typedAmount(row.inflow, currency) : null}
              onPick={(n) => {
                setRow((r) => ({ ...r, inflow: amountText(n, currency), outflow: '' }));
                setEditing(null);
              }}
            />
          ) : (
            once !== 'no' && (
              <span style={{ color: 'var(--d-text-2)', marginRight: 'auto' }}>
                Schedule: {waitsUntil(row.date, currency)}
                {row.checkNumber.trim() && ` ${NO_CHECK_NUMBER}`}
              </span>
            )
          )}
          <Button onPress={onClose}>Cancel</Button>
          {/* Dated ahead, both ways are in view, as Actual shows Schedule beside Add; the default is the primary, and Enter's. */}
          {once === 'no' ? (
            <Button variant="primary" onPress={save}>
              Save
            </Button>
          ) : (
            (once === 'default' ? [false, true] : [true, false]).map((schedule, i) => (
              <Button key={String(schedule)} variant={i === 1 ? 'primary' : undefined} onPress={() => press(schedule)}>
                {schedule ? 'Schedule' : 'Enter now'}
              </Button>
            ))
          )}
        </Stack>
      </td>
    </tr>
  );
}
