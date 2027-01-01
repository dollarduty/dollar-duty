// Report a problem, as the phone's (ui/sheets/settings/report-problem.tsx), over the same words and sender: in the
// Help menu, and offered where something has just failed (the crash screen, an import). Everything sent is shown first.
import { useState } from 'react';
import { type Context, MAX_FEEDBACK_LENGTH } from '../../feedback/message';
import {
  buildFeedback,
  FEEDBACK_ABOUT,
  FEEDBACK_DESKTOP,
  FEEDBACK_PLACEHOLDER,
  FEEDBACK_SENDING,
  FEEDBACK_SENT,
  FEEDBACK_WORDS,
  REPORT_ABOUT,
  REPORT_DESKTOP,
  REPORT_PLACEHOLDER,
  REPORT_SEND_DESKTOP,
  reportDetails,
  type Sent,
  sendFeedback,
} from '../../feedback/send';
import { contextNow, noteProblem } from '../../feedback/trail';
import { Button, Dialog, Paragraph, Stack } from '../kit';

/** The form both dialogs are: the person's words, what goes with them said below (`about`), and Send. */
function MessageDialog({
  title,
  placeholder,
  about,
  sendLabel,
  context,
  onClose,
}: {
  title: string;
  placeholder: string;
  about: string;
  sendLabel: string;
  context?: Context;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [state, setState] = useState<Sent | 'sending' | null>(null);
  const send = async () => {
    setState('sending');
    setState(await sendFeedback(buildFeedback(text, context)));
  };
  const failed = state !== null && state !== 'sending' && state !== 'sent';
  if (state === 'sent')
    return (
      <Dialog title={title} width={560} className="dd-report-dialog" onClose={onClose}>
        <Stack style={{ gap: 12 }}>
          <Paragraph role="status" style={{ margin: 0 }}>
            {FEEDBACK_SENT}
          </Paragraph>
          <Stack row justify="flex-end">
            <Button variant="primary" autoFocus onPress={onClose}>
              Done
            </Button>
          </Stack>
        </Stack>
      </Dialog>
    );
  return (
    <Dialog title={title} width={560} className="dd-report-dialog" onClose={onClose}>
      <Stack style={{ gap: 12 }}>
        <textarea
          className="dd-report-text"
          autoFocus
          rows={5}
          maxLength={MAX_FEEDBACK_LENGTH}
          placeholder={placeholder}
          aria-label={title}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (state !== 'sending') setState(null);
          }}
        />
        <Paragraph
          role={failed ? 'alert' : undefined}
          style={{ margin: 0, color: failed ? 'var(--d-neg-fg)' : 'var(--d-muted)' }}
        >
          {failed ? FEEDBACK_WORDS[state] : about}
        </Paragraph>
        {context && (
          <dl className="dd-report-details" aria-label="Included with this report">
            {reportDetails(buildFeedback(text, context)).map((d) => (
              <div key={d.label} data-detail={d.label}>
                <dt>{d.label}</dt>
                <dd>{d.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <Stack row justify="flex-end" gap={8}>
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" isDisabled={text.trim() === '' || state === 'sending'} onPress={() => void send()}>
            {state === 'sending' ? FEEDBACK_SENDING : sendLabel}
          </Button>
        </Stack>
      </Stack>
    </Dialog>
  );
}

export function ReportDialog({ crash, onClose }: { crash?: unknown; onClose: () => void }) {
  // Taken once, as the dialog opens: what is shown is exactly what is sent.
  const [context] = useState(() => contextNow(crash));
  return (
    <MessageDialog
      title={REPORT_DESKTOP}
      placeholder={REPORT_PLACEHOLDER}
      about={REPORT_ABOUT}
      sendLabel={REPORT_SEND_DESKTOP}
      context={context}
      onClose={onClose}
    />
  );
}

/** Send feedback, as the phone's Settings → Help: the words alone, with no context. */
export function FeedbackDialog({ onClose }: { onClose: () => void }) {
  return (
    <MessageDialog
      title={FEEDBACK_DESKTOP}
      placeholder={FEEDBACK_PLACEHOLDER}
      about={FEEDBACK_ABOUT}
      sendLabel={FEEDBACK_DESKTOP}
      onClose={onClose}
    />
  );
}

/** A quiet button where something failed, which opens the dialog. */
export function ReportLink({ what, crash }: { what: string; crash?: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="bare"
        style={{ alignSelf: 'flex-start' }}
        onPress={() => {
          noteProblem(what);
          setOpen(true);
        }}
      >
        {REPORT_DESKTOP}
      </Button>
      {open && <ReportDialog crash={crash} onClose={() => setOpen(false)} />}
    </>
  );
}
