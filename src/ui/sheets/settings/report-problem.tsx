// Report a Problem: the person's words, and what a fix needs to find the bug (feedback/trail.ts), all of it shown before
// it goes. It waits quietly in Settings, and is offered only where something has just failed: the crash screen, an import.
import { useState } from 'react';
import { MAX_FEEDBACK_LENGTH } from '../../../feedback/message';
import {
  buildFeedback,
  FEEDBACK_SENDING,
  FEEDBACK_SENT,
  FEEDBACK_WORDS,
  REPORT,
  REPORT_ABOUT,
  REPORT_PLACEHOLDER,
  REPORT_SEND,
  reportDetails,
  type Sent,
  sendFeedback,
} from '../../../feedback/send';
import { contextNow, noteProblem } from '../../../feedback/trail';

export { REPORT };
export { noteScreen } from '../../../feedback/trail';

export function ReportForm({ crash }: { crash?: unknown }) {
  const [text, setText] = useState('');
  const [state, setState] = useState<Sent | 'sending' | null>(null);
  // Taken once, as the form opens: what is shown is exactly what is sent.
  const [context] = useState(() => contextNow(crash));
  const send = async () => {
    setState('sending');
    const sent = await sendFeedback(buildFeedback(text, context));
    setState(sent);
    if (sent === 'sent') setText('');
  };
  const failed = state !== null && state !== 'sending' && state !== 'sent';
  return (
    <>
      <section className="ios-section">
        <div className="ios-group">
          <textarea
            className="feedback-text"
            rows={5}
            maxLength={MAX_FEEDBACK_LENGTH}
            placeholder={REPORT_PLACEHOLDER}
            aria-label={REPORT}
            value={text}
            onInput={(e) => {
              setText(e.currentTarget.value);
              if (state !== 'sending') setState(null);
            }}
          />
          <button
            type="button"
            className="ios-row tinted"
            disabled={text.trim() === '' || state === 'sending'}
            onClick={() => void send()}
          >
            {state === 'sending' ? FEEDBACK_SENDING : REPORT_SEND}
          </button>
        </div>
        <p className="ios-section-footer" role={failed ? 'alert' : 'status'}>
          {state === 'sent' ? FEEDBACK_SENT : failed ? FEEDBACK_WORDS[state] : REPORT_ABOUT}
        </p>
      </section>
      <dl className="report-details">
        {reportDetails(buildFeedback(text, context)).map((d) => (
          <div key={d.label}>
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** A quiet link where something failed, which opens the form in its place. */
export function ReportLink({ what, crash }: { what: string; crash?: unknown }) {
  const [open, setOpen] = useState(false);
  if (open)
    return (
      <div className="report-inline">
        <ReportForm crash={crash} />
      </div>
    );
  return (
    <button
      type="button"
      className="link report-link"
      onClick={() => {
        noteProblem(what);
        setOpen(true);
      }}
    >
      {REPORT}
    </button>
  );
}
