// Settings → Send Feedback: a few words to the people who make the app, with the build and kind of device they came
// from. Nothing from the budget goes with it.
import { useState } from 'react';
import { MAX_FEEDBACK_LENGTH } from '../../../feedback/message';
import {
  buildFeedback,
  FEEDBACK_ABOUT,
  FEEDBACK_PLACEHOLDER,
  FEEDBACK_SEND,
  FEEDBACK_SENDING,
  FEEDBACK_SENT,
  FEEDBACK_WORDS,
  type Sent,
  sendFeedback,
} from '../../../feedback/send';
import type { LandingFeedback } from '../../landing/landing-feedback';

export function FeedbackPage() {
  const [text, setText] = useState('');
  const [state, setState] = useState<Sent | 'sending' | null>(null);
  const send = async () => {
    setState('sending');
    const sent = await sendFeedback(buildFeedback(text));
    setState(sent);
    if (sent === 'sent') setText('');
  };
  return (
    <section className="ios-section">
      <div className="ios-group">
        <textarea
          className="feedback-text"
          rows={6}
          maxLength={MAX_FEEDBACK_LENGTH}
          placeholder={FEEDBACK_PLACEHOLDER}
          aria-label="Feedback"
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
          {state === 'sending' ? FEEDBACK_SENDING : FEEDBACK_SEND}
        </button>
      </div>
      <p className="ios-section-footer">
        {state === 'sent' ? FEEDBACK_SENT : state && state !== 'sending' ? FEEDBACK_WORDS[state] : FEEDBACK_ABOUT}
      </p>
    </section>
  );
}

/** The landing page's footer form: the same sender and words as this page, handed to it by the shell. */
export const landingFeedback: LandingFeedback = {
  async send(text) {
    const sent = await sendFeedback(buildFeedback(text));
    return { sent: sent === 'sent', message: sent === 'sent' ? FEEDBACK_SENT : FEEDBACK_WORDS[sent] };
  },
  maxLength: MAX_FEEDBACK_LENGTH,
  words: { placeholder: FEEDBACK_PLACEHOLDER, send: FEEDBACK_SEND, sending: FEEDBACK_SENDING, about: FEEDBACK_ABOUT },
};
