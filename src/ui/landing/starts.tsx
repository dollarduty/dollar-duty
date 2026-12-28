// "Start with the budget you have": what you have now picks the one start shown, the app's own screen for it beside what
// comes across. From Dia's page for people leaving Arc: the real import screen, then what arrived. The screens are the
// app's own, on made-up budgets; an AI assistant's start is a chat, with the
// prompt to copy.
import { useId } from 'react';
import actual from '../../assets/apps/actual.png';
import claude from '../../assets/apps/claude.png';
import nynab from '../../assets/apps/nynab.png';
import ynab4 from '../../assets/apps/ynab4.png';
import ours from '../../assets/brand/icon.svg';
import sizes from '../../assets/landing/workflows/workflows.json';
import { CopyPrompt } from './copy-prompt';
import { Screen } from './film';

interface Start {
  id: string;
  title: string;
  icon?: string;
  heading: string;
  line: string;
  /** What comes across, or what happens. */
  gets: string[];
  /** The app's screen for it, and what that shows. */
  screen?: { name: 'ynab4' | 'nynab' | 'actual' | 'fresh'; alt: string };
}
const STARTS: Start[] = [
  {
    id: 'ynab4',
    title: 'YNAB4',
    icon: ynab4,
    heading: 'Nothing to import',
    line: 'Already in your Dropbox? Just open it.',
    gets: ['The same budget, in the same folder', 'YNAB4 still opens it', 'Both show the same numbers'],
    screen: { name: 'ynab4', alt: 'Open a budget, listing the budgets in the YNAB folder' },
  },
  {
    id: 'nynab',
    title: 'nYNAB',
    icon: nynab,
    heading: 'Copy your plan over',
    line: 'With an access token or a .json file. YNAB stays as it was.',
    gets: [
      'Accounts, checked against YNAB’s balances',
      'Categories, targets and schedules',
      'The same numbers, every month checked',
    ],
    screen: { name: 'nynab', alt: 'A plan read from YNAB, its accounts matched, before it is imported' },
  },
  {
    id: 'actual',
    title: 'Actual Budget',
    icon: actual,
    heading: 'Drop in the .zip it exports',
    line: 'Nothing changes in Actual.',
    gets: [
      'Accounts, checked against Actual’s balances',
      'Categories and schedules',
      'A list of anything left out, before you say yes',
    ],
    screen: { name: 'actual', alt: 'A budget read from Actual, its accounts matched, before it is imported' },
  },
  {
    id: 'agent',
    title: 'an AI assistant',
    icon: claude,
    heading: 'Hand it your bank statements',
    line: 'And see what happens.',
    gets: ['Copy the setup prompt', 'It makes the budget', 'Every change can be undone'],
  },
  {
    id: 'fresh',
    title: 'nothing yet',
    heading: 'Start with a name',
    line: 'Get a starter budget, then add a bank file.',
    gets: ['Ready-made categories', 'Change any of them', 'CSV, QIF, OFX and QFX files'],
    screen: { name: 'fresh', alt: 'A new budget, with a name to give it' },
  },
];

/** Buttons that pick one of `of`, each with its app's icon; one that comes from no other app has this one's. */
const Picks = ({
  of,
  id,
  onPick,
}: {
  of: { id: string; title: string; icon?: string }[];
  id: string;
  onPick: (id: string) => void;
}) => (
  <>
    {of.map((x) => (
      <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => onPick(x.id)}>
        <img className={x.icon ? undefined : 'brand-icon'} src={x.icon ?? ours} alt="" width={180} height={180} />
        {x.title}
      </button>
    ))}
  </>
);

function Shown({ s }: { s: Start }) {
  if (!s.screen)
    return (
      <div className="landing-chat landing-from-chat">
        <p className="landing-chat-me">Make me a budget on dollarduty.org from these two bank statements.</p>
        <p className="landing-chat-ai">Done. Every dollar has a job. We should talk about the takeaway.</p>
        <p className="landing-chat-me">Undo that last bit.</p>
      </div>
    );
  const { w, h } = sizes[`import-${s.screen.name}`];
  return (
    <div className="landing-from-screen" style={{ width: w }}>
      <Screen path={`import/${s.screen.name}`} alt={s.screen.alt} w={w} h={h} />
    </div>
  );
}

/** "I have…": five buttons, and the one start that fits. */
export function Starts({ id, onPick }: { id: string; onPick: (id: string) => void }) {
  const label = useId();
  const s = STARTS.find((x) => x.id === id) ?? STARTS[0];
  return (
    <>
      <fieldset className="landing-have" aria-labelledby={label}>
        <span id={label}>I have</span>
        <Picks of={STARTS} id={id} onPick={onPick} />
      </fieldset>
      <div className="landing-begin" key={id}>
        <div className="landing-from-words" aria-live="polite">
          <h3>{s.heading}</h3>
          <p>{s.line}</p>
          <ul>
            {s.gets.map((g) => (
              <li key={g}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
                {g}
              </li>
            ))}
          </ul>
          {id === 'agent' && (
            <p className="landing-agent">
              <CopyPrompt />
            </p>
          )}
        </div>
        <div className="landing-from-stage landing-stage">
          <div className="landing-from-held">
            <Shown s={s} />
            <img
              className={`landing-from-badge${s.icon ? '' : ' brand-icon'}`}
              src={s.icon ?? ours}
              alt=""
              width={180}
              height={180}
            />
          </div>
        </div>
      </div>
    </>
  );
}
