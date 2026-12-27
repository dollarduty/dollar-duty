// Settings → Help: the help topics on the site (/docs), what each release changed, and the two ways to write to us,
// in the order of the desktop's Help menu (desktop/app/HelpMenu.tsx).
import { FEEDBACK_SEND, REPORT } from '../../../feedback/send';
import { HELP_WORDS, helpHref } from '../../../views/help';
import { releases, WHATS_NEW } from '../../../views/whats-new';
import { Chevron } from '../pickers/chevron';

export function HelpPage({ onOpen }: { onOpen: (page: 'whats-new' | 'feedback' | 'report') => void }) {
  const row = (page: 'whats-new' | 'feedback' | 'report', label: string) => (
    <button type="button" className="ios-row" onClick={() => onOpen(page)}>
      <span className="ios-row-label grow">{label}</span>
      <Chevron />
    </button>
  );
  return (
    <>
      <section className="ios-section">
        <div className="ios-group">
          <a className="ios-row" href={helpHref()} target="_blank" rel="noopener">
            <span className="ios-row-label grow">{HELP_WORDS.topics.phone}</span>
            <Chevron />
          </a>
          {releases().length > 0 && row('whats-new', WHATS_NEW)}
        </div>
      </section>
      <section className="ios-section">
        <div className="ios-group">
          {row('feedback', FEEDBACK_SEND)}
          {row('report', REPORT)}
        </div>
      </section>
    </>
  );
}
