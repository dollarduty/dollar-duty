// What each flag is called, all six at once, as new YNAB's Edit Flags. A blank one goes by its colour, shown in its field.
import { useState } from 'react';
import { FLAG_NAME_MAX, FLAGS, type FlagNames } from '../../engine/budget/model';
import { failureWords } from '../../engine/words/problem';
import { useOpenBudget, useView } from '../data/context';
import { Button, Icon, Stack, Text, TextField } from '../kit';
import { FLAG_COLORS } from '../ui/flags';

export function FlagNamesForm({ onClose }: { onClose: () => void }) {
  const open = useOpenBudget();
  const { flagNames } = useView();
  const [names, setNames] = useState<FlagNames>(flagNames);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const save = async () => {
    setBusy(true);
    setProblem('');
    try {
      await open.setFlagNames(names);
      onClose();
    } catch (e) {
      setProblem(failureWords(e));
      setBusy(false);
    }
  };
  return (
    <form
      aria-label="Edit flags"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
    >
      <Stack style={{ padding: 12, gap: 10, width: 280 }}>
        <Text style={{ fontWeight: 'var(--fw-medium)' }}>Edit flags</Text>
        {FLAGS.map((f, i) => (
          <Stack key={f} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="flag" size={16} className="dd-pennant" style={{ color: FLAG_COLORS[f] }} />
            <TextField
              aria-label={`${f} flag’s name`}
              placeholder={f}
              maxLength={FLAG_NAME_MAX}
              value={names[f] ?? ''}
              onChange={(name) => setNames((n) => ({ ...n, [f]: name }))}
              autoFocus={i === 0}
              style={{ flex: 1, minWidth: 0 }}
            />
          </Stack>
        ))}
        <Text style={{ color: 'var(--d-text-2)' }}>YNAB4 shows the colors only.</Text>
        {problem && (
          <Text role="alert" style={{ color: 'var(--d-neg-fg)' }}>
            {problem}
          </Text>
        )}
        <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={busy}>
            Save
          </Button>
        </Stack>
      </Stack>
    </form>
  );
}
