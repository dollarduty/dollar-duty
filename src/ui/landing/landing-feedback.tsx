// The landing page's feedback: the footer's Feedback button and the form it opens.
import { useEffect, useRef, useState } from 'react';

/** The footer's feedback form, handed in by the app so this page sends nothing itself (test/architecture.test.ts). */
export interface LandingFeedback {
  /** Sends the text; says whether it went and the words to show either way. */
  send: (text: string) => Promise<{ sent: boolean; message: string }>;
  maxLength: number;
  words: { placeholder: string; send: string; sending: string; about: string };
}

export function useFeedback(feedback: LandingFeedback | undefined) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackState, setFeedbackState] = useState<{ sent: boolean; message: string } | 'sending' | null>(null);
  const feedbackLink = useRef<HTMLButtonElement>(null);
  const feedbackField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (feedbackOpen) feedbackField.current?.focus();
  }, [feedbackOpen]);
  useEffect(() => {
    if (!feedbackOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setFeedbackOpen(false);
      feedbackLink.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [feedbackOpen]);
  const closeFeedback = () => {
    setFeedbackOpen(false);
    feedbackLink.current?.focus();
  };
  const submitFeedback = async () => {
    if (!feedback || feedbackText.trim() === '' || feedbackState === 'sending') return;
    setFeedbackState('sending');
    const result = await feedback.send(feedbackText);
    setFeedbackState(result);
    if (result.sent) setFeedbackText('');
  };
  return {
    feedbackOpen,
    setFeedbackOpen,
    feedbackText,
    setFeedbackText,
    feedbackState,
    setFeedbackState,
    feedbackLink,
    feedbackField,
    closeFeedback,
    submitFeedback,
  };
}

type State = ReturnType<typeof useFeedback>;

export function FeedbackButton({ state, formId }: { state: State; formId: string }) {
  const { feedbackOpen, setFeedbackOpen, feedbackLink, closeFeedback } = state;
  return (
    <button
      type="button"
      className="landing-foot-link"
      ref={feedbackLink}
      aria-expanded={feedbackOpen}
      aria-controls={formId}
      onClick={() => (feedbackOpen ? closeFeedback() : setFeedbackOpen(true))}
    >
      Feedback
    </button>
  );
}

export function FeedbackForm({ id, feedback, state }: { id: string; feedback: LandingFeedback; state: State }) {
  const {
    feedbackText,
    setFeedbackText,
    feedbackState,
    setFeedbackState,
    feedbackField,
    closeFeedback,
    submitFeedback,
  } = state;
  return (
    <form
      id={id}
      className="landing-feedback"
      onSubmit={(e) => {
        e.preventDefault();
        void submitFeedback();
      }}
    >
      <label className="landing-feedback-label" htmlFor={`${id}-text`}>
        Feedback
      </label>
      <textarea
        id={`${id}-text`}
        ref={feedbackField}
        className="landing-feedback-text"
        rows={4}
        maxLength={feedback.maxLength}
        placeholder={feedback.words.placeholder}
        value={feedbackText}
        onInput={(e) => {
          setFeedbackText(e.currentTarget.value);
          if (feedbackState !== 'sending') setFeedbackState(null);
        }}
      />
      <div className="landing-feedback-actions">
        <span className="landing-feedback-count" aria-hidden="true">
          {`${feedbackText.length}/${feedback.maxLength}`}
        </span>
        <button
          type="button"
          className="landing-btn landing-btn-primary landing-feedback-send"
          disabled={feedbackText.trim() === '' || feedbackState === 'sending'}
          onClick={() => void submitFeedback()}
        >
          {feedbackState === 'sending' ? feedback.words.sending : feedback.words.send}
        </button>
        <button type="button" className="landing-btn landing-btn-soft landing-feedback-close" onClick={closeFeedback}>
          Close
        </button>
      </div>
      <p
        className={`landing-feedback-note${!feedbackState || feedbackState === 'sending' || feedbackState.sent ? '' : ' is-error'}`}
        role={!feedbackState || feedbackState === 'sending' || feedbackState.sent ? 'status' : 'alert'}
      >
        {feedbackState && feedbackState !== 'sending' ? feedbackState.message : feedback.words.about}
      </p>
    </form>
  );
}
