// The selected transactions' two forms: one memo for them all, and their payee's new name.
import { useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import type { Payee, Transaction } from '../../engine/budget/model';
import { renameOf } from '../../engine/edit';
import { Button, Stack, Text, TextField } from '../kit';

export function MemoForm({
  chosen,
  onSave,
  onClose,
}: {
  chosen: Transaction[];
  onSave: (memo: string) => void;
  onClose: () => void;
}) {
  // The memo they share, to start from.
  const [memo, setMemo] = useState(() => {
    const memos = new Set(chosen.map((t) => t.memo ?? ''));
    return memos.size === 1 ? [...memos][0] : '';
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(memo);
      }}
    >
      <Stack style={{ padding: 12, gap: 10, width: 280 }}>
        <Text style={{ fontWeight: 'var(--fw-medium)' }}>Memo</Text>
        <Text style={{ color: 'var(--d-text-2)' }}>
          {chosen.length === 1
            ? 'The memo for this transaction.'
            : `One memo for all ${chosen.length} transactions. Empty clears them.`}
        </Text>
        <TextField aria-label="Memo" value={memo} onChange={setMemo} autoFocus />
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Save
          </Button>
        </Stack>
      </Stack>
    </form>
  );
}

/** A name another payee has combines the two, once `onCombine` has asked. */
export function RenameForm({
  payee,
  allPayees,
  onRename,
  onCombine,
  onClose,
}: {
  payee: Payee;
  allPayees: Payee[];
  onRename: (change: Change) => void;
  onCombine: (change: Change, name: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(payee.name);
  const [problem, setProblem] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const r = renameOf(payee, name, allPayees);
        if (!r) return onClose();
        if ('problem' in r) return setProblem(r.problem);
        if (r.into) onCombine(r.change, name.trim());
        else onRename(r.change);
      }}
    >
      <Stack style={{ padding: 12, gap: 10, width: 280 }}>
        <Text style={{ fontWeight: 'var(--fw-medium)' }}>Rename payee</Text>
        <Text style={{ color: 'var(--d-text-2)' }}>
          Every transaction with “{payee.name}”, entered and scheduled, takes the new name.
        </Text>
        <TextField
          aria-label="New payee name"
          value={name}
          onChange={setName}
          autoFocus
          aria-invalid={problem ? true : undefined}
        />
        {problem && <Text style={{ color: 'var(--d-neg-fg)' }}>{problem}</Text>}
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit">
            Rename
          </Button>
        </Stack>
      </Stack>
    </form>
  );
}
