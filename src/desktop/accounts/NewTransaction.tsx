// Actual's new-transaction row, at the top of the table: Tab across its cells, Enter adds it (and opens a fresh row on
// the same date and account, as Actual keeps adding), Escape or Cancel closes it. Picking a payee fills in its usual
// category, as desktop's autofill does; picking another account makes it a transfer. "Split Transaction" in the category
// list opens lines beneath it, as on a saved row; the row adds once they come to its amount. What it adds is
// model/register.ts's.
import { useView } from '../data/context';
import { addLine, balanced, distribute, lineEdit, removeLine } from '../model/register';
import { AmountLeft, SplitLines } from './SplitLines';
import { Confirm } from '../kit';
import { NewTransactionCells } from './NewTransactionCells';
import { NewTransactionFoot } from './NewTransactionFoot';
import { type NewTransactionProps, useNewTransaction } from './use-new-transaction';

export function NewTransaction(props: NewTransactionProps) {
  const { all, onClose } = props;
  const { currency } = useView();
  const at = useNewTransaction(props);
  const { row, split, setLines, columns, enter, escapes, onUndoKey } = at;
  return (
    <>
      <tr
        data-new-row=""
        onKeyDownCapture={(e) => {
          onUndoKey(e);
          escapes.onKeyDownCapture(e);
        }}
        onKeyDown={escapes.onKeyDown}
        style={{ backgroundColor: 'var(--d-selected)' }}
      >
        <td />
        <td />
        {columns.flag && <td />}
        <NewTransactionCells at={at} all={all} />
      </tr>
      {split && (
        <SplitLines
          lines={split.lines}
          accountId={row.accountId}
          payee={row.payee && 'payee' in row.payee ? row.payee.payee.name : ''}
          all={all}
          editable
          onEdit={(i, set) => {
            setLines((d) => lineEdit(d, i, set, currency));
            return lineEdit(split, i, set, currency).lines.length > split.lines.length;
          }}
          onRemove={(i) => setLines((d) => removeLine(d, i))}
          onDown={enter}
          rowKeys={escapes}
        />
      )}
      {split && !balanced(split, currency) && (
        <AmountLeft
          draft={split}
          all={all}
          onDistribute={() => setLines((d) => distribute(d, currency))}
          onAddLine={() => setLines(addLine)}
          onDiscard={at.discardSplit}
          rowKeys={escapes}
        />
      )}
      <NewTransactionFoot at={at} all={all} onClose={onClose} />
      {at.asking && (
        <Confirm
          triggerRef={{ current: at.asking }}
          message="Add it without a category?"
          onConfirm={at.addAnyway}
          onCancel={at.dontAdd}
        />
      )}
    </>
  );
}
