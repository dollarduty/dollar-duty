import { useEffect, useRef, useState } from 'react';
import { COPIED_LABEL, COPY_LABEL, SETUP_PROMPT } from './setup-prompt';

/** How long the button says it copied. */
const COPIED_MS = 4000;

/**
 * Copies the prompt that has an AI assistant set Dollar Duty up. Where the browser won't copy, the prompt opens under
 * the button, already selected, to copy by hand. `line`: as words in a line, not a button's shape.
 */
export function CopyPrompt({ line }: { line?: boolean }) {
  // Counts copies, so copying again starts the wait again.
  const [copied, setCopied] = useState(0);
  // Its words roll only when they change, not as the page opens.
  const [pressed, setPressed] = useState(false);
  const [refused, setRefused] = useState(false);
  const words = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(0), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  useEffect(() => {
    if (refused) words.current?.select();
  }, [refused]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SETUP_PROMPT);
      setRefused(false);
      setPressed(true);
      setCopied((n) => n + 1);
    } catch {
      setRefused(true);
      words.current?.select();
    }
  };
  const now = copied ? 'copied' : 'back';
  const changed = pressed ? now : undefined;
  return (
    <>
      <button
        type="button"
        className={line ? 'landing-copy landing-copy-line' : 'landing-btn landing-btn-soft landing-copy'}
        onClick={copy}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            key={now}
            data-changed={changed}
            d={copied ? 'M5 12.5l4.5 4.5L19 7.5' : 'M9 9h11v11H9zM5 15H4V4h11v1'}
          />
        </svg>
        <span className="landing-copy-says" aria-live="polite" data-other={copied ? COPY_LABEL : COPIED_LABEL}>
          <span key={now} data-changed={changed}>
            {copied ? COPIED_LABEL : COPY_LABEL}
          </span>
        </span>
      </button>
      {refused && (
        <textarea
          ref={words}
          className="landing-prompt"
          aria-label="Setup prompt, to copy"
          readOnly
          rows={8}
          value={SETUP_PROMPT}
        />
      )}
    </>
  );
}
