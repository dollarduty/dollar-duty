// The budget menu's "Sign out of Dropbox": says what signing out does, sends what waits first, and if that fails (no
// network, a change the budget refuses) says why and what would be lost before letting the person sign out anyway.
import { useState } from 'react';
import { waitingWords } from '../../engine/words/receipt';
import { useBudgets, useView } from '../data/context';
import { Button, Dialog, Paragraph, Stack } from '../kit';
import { type Stuck, syncBeforeSignOut } from './sign-out';

export function SignOutDialog({ onClose, onSignOut }: { onClose: () => void; onSignOut: () => void }) {
  const budgets = useBudgets();
  const view = useView();
  const [syncing, setSyncing] = useState(false);
  const [stuck, setStuck] = useState<Stuck | null>(null);
  const waiting = waitingWords(view);

  const signOut = async () => {
    setSyncing(true);
    setStuck(null);
    const left = await syncBeforeSignOut(budgets);
    setSyncing(false);
    if (left) setStuck(left);
    else onSignOut();
  };

  return (
    <Dialog title="Sign out of Dropbox" width={460} onClose={syncing ? () => undefined : onClose}>
      <Stack style={{ gap: 12 }}>
        <Paragraph style={{ margin: 0 }}>
          Dollar Duty will forget your budgets and settings on this computer. Your budgets stay in Dropbox.
        </Paragraph>
        {stuck ? (
          <Paragraph role="alert" style={{ margin: 0, color: 'var(--d-neg-fg)' }}>
            {stuck.why} {stuck.warning}
          </Paragraph>
        ) : (
          waiting && (
            <Paragraph style={{ margin: 0 }}>{waiting} not synced yet will be sent to Dropbox first.</Paragraph>
          )
        )}
        <Stack row justify="flex-end" gap={8}>
          <Button isDisabled={syncing} onPress={onClose}>
            Cancel
          </Button>
          {stuck ? (
            <>
              <Button onPress={onSignOut}>Sign out anyway</Button>
              <Button variant="primary" autoFocus onPress={() => void signOut()}>
                Try again
              </Button>
            </>
          ) : (
            <Button variant="primary" autoFocus isDisabled={syncing} onPress={() => void signOut()}>
              {syncing ? 'Syncing…' : 'Sign out'}
            </Button>
          )}
        </Stack>
      </Stack>
    </Dialog>
  );
}
