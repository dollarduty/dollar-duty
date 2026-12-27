// Desktop's Payee Settings in Actual's modal: "Rename imported payees to <payee> if the payee" and its rules (how each
// matches and the text), a rule kept as its text is finished and removed when emptied; then Rename existing
// transactions, which asks first as it can't be undone.
import { useRef, useState } from 'react';
import type { Payee, RuleOperator } from '../../engine/budget/model';
import { RULE_OPERATORS } from '../../engine/budget/changes';
import { useChange } from '../data/context';
import { renamedBy } from '../../engine/edit';
import { Button, Confirm, Dialog, Icon, Stack, Text } from '../kit';

const field = {
  font: 'inherit',
  height: 32,
  padding: '0 8px',
  borderRadius: 6,
  border: `1px solid var(--d-input-line)`,
  background: 'var(--d-card)',
  color: 'var(--d-text)',
};

function RuleRow({
  operator,
  operand,
  onSet,
  onRemove,
}: {
  operator: RuleOperator;
  operand: string;
  onSet: (operator: RuleOperator, operand: string) => void;
  onRemove: () => void;
}) {
  const [text, setText] = useState(operand);
  const finish = () => {
    if (!text.trim()) onRemove();
    else if (text.trim() !== operand) onSet(operator, text.trim());
  };
  return (
    <Stack style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
      <select
        aria-label="How it matches"
        value={operator}
        onChange={(e) => onSet(e.target.value as RuleOperator, text.trim() || operand)}
        style={{ ...field, width: 130 }}
      >
        {RULE_OPERATORS.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <input
        aria-label="Text to match"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          finish();
        }}
        style={{ ...field, flex: 1 }}
      />
      <Button variant="bare" aria-label="Remove rule" onPress={onRemove} style={{ padding: 8 }}>
        <Icon name="close" size={10} />
      </Button>
    </Stack>
  );
}

export function PayeeRules({ payee, all, onClose }: { payee: Payee; all: Payee[]; onClose: () => void }) {
  const change = useChange();
  const [adding, setAdding] = useState<RuleOperator | null>(null);
  const [asking, setAsking] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  const renamed = renamedBy(payee, all);
  return (
    <Dialog title="Rename rules" width={560} onClose={onClose}>
      <Stack style={{ gap: 10 }}>
        <Text>
          Rename imported payees to <strong>{payee.name}</strong> if the payee:
        </Text>
        {payee.rules.map((r) => (
          <RuleRow
            key={`${r.id}:${r.operand}`}
            operator={r.operator}
            operand={r.operand}
            onSet={(operator, operand) => change({ editPayeeRule: r.id, operator, operand })}
            onRemove={() => change({ removePayeeRule: r.id })}
          />
        ))}
        {adding && (
          <RuleRow
            operator={adding}
            operand=""
            onSet={(operator, operand) => {
              if (!operand) return setAdding(operator);
              change({ addPayeeRule: payee.id, operator, operand });
              setAdding(null);
            }}
            onRemove={() => setAdding(null)}
          />
        )}
        {!payee.rules.length && !adding && <Text style={{ color: 'var(--d-muted)' }}>No rules yet.</Text>}
        <Stack style={{ flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' }}>
          <Button onPress={() => setAdding('Contains')} isDisabled={Boolean(adding)}>
            Add rule
          </Button>
          <Stack style={{ flex: 1 }} />
          {payee.rules.length > 0 && (
            <Button ref={renameButton} onPress={() => setAsking(true)} isDisabled={!renamed.length}>
              Rename existing transactions
            </Button>
          )}
          <Button variant="primary" onPress={onClose}>
            Done
          </Button>
        </Stack>
        {payee.rules.length > 0 && (
          <Text style={{ color: 'var(--d-muted)' }}>
            {renamed.length
              ? `Rename existing renames the transactions whose payee these rules match to “${payee.name}”.`
              : 'No other payee’s transactions match these rules.'}
          </Text>
        )}
      </Stack>
      {asking && (
        <Confirm
          triggerRef={renameButton}
          message={`Rename ${renamed.map((q) => `“${q.name}”`).join(', ')} to “${payee.name}”? Their transactions, entered and scheduled, move to “${payee.name}”, and ${renamed.length === 1 ? 'that payee is' : 'those payees are'} removed. This can’t be undone.`}
          okText="Rename"
          onConfirm={() => {
            setAsking(false);
            change({ renameExisting: payee.id });
          }}
          onCancel={() => setAsking(false)}
        />
      )}
    </Dialog>
  );
}
