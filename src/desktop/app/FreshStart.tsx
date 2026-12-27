// "Make a fresh start…", from the budget's menu and File: a new budget made from the open one (OpenBudget.freshStart),
// written by the importer (Budgets.importBudget), then opened. The open budget is only read; it stays as it is, and can
// be opened again from Switch budget. The dialog says what the new budget keeps and what it leaves behind before it is made.
import { importSource } from '../../engine/import';
import { useId, useState } from 'react';
import { budgetNameProblem } from '../../engine/budget/changes';
import { useBudgets, useView } from '../data/context';
import { Button, Dialog, Paragraph, Stack, TextField } from '../kit';
import { freshStartWords } from '../model/menubar';
import { failureWords } from '../../engine/words/problem';

const failed = (e: unknown) => failureWords(e);

export function FreshStartDialog({ onClose }: { onClose: () => void }) {
  const budgets = useBudgets();
  const view = useView();
  // Made once, as the dialog opens: the new budget is of the budget as it is now.
  const [plan] = useState(() => budgets.opened().freshStart());
  const [name, setName] = useState(plan?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const title = freshStartWords.replace('…', '');
  const nameId = useId();

  const make = async () => {
    if (!plan) return;
    const refused = budgetNameProblem(name);
    if (refused) return setProblem(`${refused}.`);
    setBusy(true);
    setProblem('');
    try {
      const path = await budgets.importBudget(importSource({ ...plan, name: name.trim() }));
      await budgets.open(path);
      onClose();
    } catch (e) {
      setBusy(false);
      setProblem(failed(e));
    }
  };

  return (
    <Dialog title={title} width={520} onClose={busy ? () => undefined : onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy && plan) void make();
        }}
      >
        <Stack style={{ gap: 12 }}>
          <Paragraph style={{ margin: 0 }}>
            Makes a new budget from “{view.name}”, with the same accounts, categories, payees and targets. “{view.name}”
            stays exactly as it is.
          </Paragraph>
          <Paragraph style={{ margin: 0 }}>
            Each account starts today with one starting balance: what it holds now, cleared and uncleared transactions
            together. There are no other transactions, and nothing is assigned. Closed accounts holding nothing are left
            out.
          </Paragraph>
          <Paragraph style={{ margin: 0 }}>
            Clear or reconcile your accounts first. An uncleared transaction becomes part of the starting balance, so
            don’t enter it again when it clears.
          </Paragraph>
          {plan && plan.left.length > 0 && (
            <div>
              <Paragraph style={{ margin: 0 }}>Not carried over:</Paragraph>
              <ul style={{ margin: '4px 0 0', paddingInlineStart: 20 }}>
                {plan.left.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          )}
          <Stack style={{ gap: 4 }}>
            <label htmlFor={nameId}>New budget’s name</label>
            <TextField
              id={nameId}
              autoFocus
              value={name}
              onChange={(v) => {
                setProblem('');
                setName(v);
              }}
              disabled={busy || !plan}
            />
          </Stack>
          {!plan && (
            <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
              The budget hasn’t been read yet. Try again in a moment.
            </Paragraph>
          )}
          {problem && (
            <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
              {problem}
            </Paragraph>
          )}
          <Stack row justify="flex-end" gap={8}>
            <Button isDisabled={busy} onPress={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isDisabled={busy || !plan || !name.trim()}>
              {busy ? 'Making the new budget…' : 'Make the new budget'}
            </Button>
          </Stack>
        </Stack>
      </form>
    </Dialog>
  );
}
