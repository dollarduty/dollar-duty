// The budget menu's "Rename budget…" and "Delete budget…", for the budget open now (Budgets.rename, Budgets.remove).
// Each says what it does to the budget's other devices before it does it; a refusal (a name desktop refuses, no
// connection) is shown in the dialog, and nothing changed.
import { useState } from 'react';
import { budgetNameProblem } from '../../engine/budget/changes';
import { deleteWords, RENAME_NOTE } from '../../engine/words/budget-file';
import { waitingWords } from '../../engine/words/receipt';
import { useBudgets, useView } from '../data/context';
import { forgetRecent } from '../data/recents';
import { Button, Dialog, Paragraph, Stack, TextField } from '../kit';
import { failureWords } from '../../engine/words/problem';

const failed = (e: unknown) => failureWords(e);

export function RenameBudgetDialog({ onClose }: { onClose: () => void }) {
  const budgets = useBudgets();
  const view = useView();
  const [name, setName] = useState(view.name);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const unchanged = name.trim() === view.name;

  const rename = async () => {
    const refused = budgetNameProblem(name);
    if (refused) return setProblem(refused);
    setBusy(true);
    setProblem('');
    try {
      await budgets.rename(view.path, name);
      forgetRecent(view.path);
      onClose();
    } catch (e) {
      setBusy(false);
      setProblem(failed(e));
    }
  };

  return (
    <Dialog title="Rename budget" width={460} onClose={busy ? () => undefined : onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && !unchanged) void rename();
        }}
      >
        <Stack style={{ gap: 12 }}>
          <TextField aria-label="Budget name" autoFocus value={name} onChange={setName} disabled={busy} />
          <Paragraph style={{ margin: 0 }}>{RENAME_NOTE}</Paragraph>
          {problem && (
            <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
              {problem}
            </Paragraph>
          )}
          <Stack row justify="flex-end" gap={8}>
            <Button isDisabled={busy} onPress={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isDisabled={busy || unchanged}>
              {busy ? 'Renaming…' : 'Rename'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Dialog>
  );
}

export function DeleteBudgetDialog({ onClose }: { onClose: () => void }) {
  const budgets = useBudgets();
  const view = useView();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // Kept as the dialog opened: once deleted, the view is of no budget.
  const [{ path, name, waiting }] = useState(() => ({
    path: view.path,
    name: view.name,
    waiting: view.waiting ? waitingWords({ ...view, waitingElsewhere: [] }) : undefined,
  }));

  const remove = async () => {
    setBusy(true);
    setProblem('');
    try {
      await budgets.remove(path);
      forgetRecent(path);
      onClose();
    } catch (e) {
      setBusy(false);
      setProblem(failed(e));
    }
  };

  return (
    <Dialog title="Delete budget" width={460} onClose={busy ? () => undefined : onClose}>
      <Stack style={{ gap: 12 }}>
        {deleteWords(name, waiting).map((line) => (
          <Paragraph key={line} style={{ margin: 0 }}>
            {line}
          </Paragraph>
        ))}
        {problem && (
          <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
            {problem}
          </Paragraph>
        )}
        <Stack row justify="flex-end" gap={8}>
          <Button autoFocus isDisabled={busy} onPress={onClose}>
            Cancel
          </Button>
          <Button variant="primary" isDisabled={busy} onPress={() => void remove()}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </Stack>
      </Stack>
    </Dialog>
  );
}
