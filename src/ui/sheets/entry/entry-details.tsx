// The entry sheet's form: who and what for, the date, the memo and marks, and how often it comes.
import {
  FLAGS,
  flagLabel,
  flagWords,
  FREQUENCIES,
  FREQUENCY_NAMES,
  type Frequency,
} from '../../../engine/budget/model';
import { guessReason } from '../../../engine/budget/view';
import { countsNow, waitsUntil } from '../../../engine/words/one-time';
import { FLAG_COLORS, Icon } from '../../kit';
import { Calendar, relativeDay } from './calendar';
import { accountLabel, NavRow, Suggested } from './entry-rows';
import type { FlagNaming } from './flag-names-page';
import type { Entry } from './use-entry';

/** Payee, category, account and date. */
export function EntryMain({ entry }: { entry: Entry }) {
  const { original, picksAccount, form, push } = entry;
  const { kind, payee, lines } = form;
  const { account, transferTo, needsCategory, category, split } = entry.derived;
  return (
    <div className="ios-group with-icons">
      {kind === 'transfer' ? (
        <>
          <NavRow
            icon="account"
            label="From"
            value={account ? accountLabel(account) : undefined}
            onClick={original ? undefined : () => push('account')}
          />
          <NavRow
            icon="transfer"
            label="To"
            value={transferTo ? accountLabel(transferTo) : undefined}
            onClick={original ? undefined : () => push('to')}
          />
        </>
      ) : (
        <NavRow icon="payee" label="Payee" value={payee?.name} onClick={() => push('payee')} />
      )}
      {needsCategory &&
        (split ? (
          <NavRow
            icon="category"
            label="Category"
            value={`Split (${lines?.length ?? 0})`}
            onClick={() => push('split')}
          />
        ) : (
          <NavRow
            icon="category"
            label="Category"
            value={
              form.categoryGuess && !form.payeeSuggested && category ? (
                <Suggested title={guessReason(form.categoryGuess)}>{category.name}</Suggested>
              ) : (
                category?.name
              )
            }
            onClick={() => push('category')}
          />
        ))}
      {kind !== 'transfer' && (
        <NavRow
          icon="account"
          label="Account"
          value={account ? accountLabel(account) : undefined}
          onClick={!original || picksAccount ? () => push('account') : undefined}
        />
      )}
      <DateRow entry={entry} />
    </div>
  );
}

/** The date, and the calendar it unfolds. */
function DateRow({ entry }: { entry: Entry }) {
  const { lists, onceOn, dispatch } = entry;
  const { date, showCalendar } = entry.form;
  return (
    <>
      <button
        type="button"
        className="ios-row"
        aria-expanded={showCalendar}
        onClick={() => dispatch({ type: 'toggleCalendar' })}
      >
        <span className="ios-row-icon">
          <Icon name="date" />
        </span>
        <span className="ios-row-label">Date</span>
        <span className={`ios-row-value ${showCalendar ? 'tinted-value' : ''}`}>
          {relativeDay(date, lists.today) ? `${relativeDay(date, lists.today)}, ` : ''}
          {lists.currency.longDate(date)}
        </span>
      </button>
      <div className={`ios-expand ${showCalendar ? 'open' : ''}`}>
        <div>
          {showCalendar && (
            <Calendar
              value={date}
              now={lists.today}
              dates={lists.currency.dates}
              onPick={(d) => {
                dispatch({ type: 'date', date: d, once: onceOn(d) });
                // Let the new selection show for a moment before folding the calendar away.
                setTimeout(() => dispatch({ type: 'calendar', open: false }), 220);
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}

/** The memo, a check number, cleared, and the flag. */
export function EntryMarks({ entry, flags }: { entry: Entry; flags?: FlagNaming }) {
  const { original, dispatch } = entry;
  const { memo, checkNumber, cleared, repeat } = entry.form;
  return (
    <div className="ios-group with-icons">
      <label className="ios-row">
        <span className="ios-row-icon">
          <Icon name="memo" />
        </span>
        <input
          className="ios-field"
          onFocus={() => dispatch({ type: 'pad', open: false })}
          value={memo}
          placeholder="Memo"
          enterKeyHint="done"
          onInput={(e) => dispatch({ type: 'memo', memo: e.currentTarget.value })}
          aria-label="Memo"
        />
      </label>
      {/* A check number is the transaction's own (desktop's Check column); a scheduled one has none. Shown only
          on a transaction opened with one, so clearing it doesn't take the field away; new checks are entered on
          desktop. */}
      {!repeat && original?.checkNumber && (
        <label className="ios-row">
          <span className="ios-row-icon">
            <Icon name="check" />
          </span>
          <input
            className="ios-field"
            onFocus={() => dispatch({ type: 'pad', open: false })}
            value={checkNumber}
            placeholder="Check Number"
            inputMode="numeric"
            enterKeyHint="done"
            onInput={(e) => dispatch({ type: 'checkNumber', checkNumber: e.currentTarget.value })}
            aria-label="Check Number"
          />
        </label>
      )}
      {/* A scheduled transaction is entered uncleared, as desktop enters one. */}
      {!repeat && (
        <label className="ios-row">
          <span className="ios-row-icon">
            <Icon name="cleared" />
          </span>
          <span className="ios-row-label grow">Cleared</span>
          {/* Safari's own switch (with its haptic) where supported; a checkbox elsewhere. */}
          <input
            type="checkbox"
            {...{ switch: '' }}
            role="switch"
            aria-checked={cleared}
            checked={cleared}
            onChange={(e) => dispatch({ type: 'cleared', cleared: e.currentTarget.checked })}
          />
        </label>
      )}
      <FlagRow entry={entry} flags={flags} />
    </div>
  );
}

function FlagRow({ entry, flags }: { entry: Entry; flags?: FlagNaming }) {
  const { dispatch, push } = entry;
  const names = flags?.names ?? {};
  const { flag } = entry.form;
  // In a group named Flag, so a colour alone says enough.
  const said = (f: string) => (f && flagLabel(f, names) === f ? f : flagWords(f, names));
  return (
    <>
      <div className="ios-row">
        <span className="ios-row-icon">
          <Icon name="flag" color={flag ? FLAG_COLORS[flag] : undefined} />
        </span>
        <span id="flag-label" className="ios-row-label grow">
          Flag
        </span>
        {/* Every flag is one tap away, as desktop's row of colours shows them: no wheel to open. */}
        <fieldset className="flag-picker" aria-labelledby="flag-label">
          {['', ...FLAGS].map((f) => (
            <label
              key={f || 'None'}
              className="flag-option"
              title={said(f)}
              style={{ '--flag': FLAG_COLORS[f] ?? 'var(--ios-secondary-label)' }}
            >
              <input
                className="flag-input"
                type="radio"
                name="flag"
                value={f}
                aria-label={said(f)}
                checked={flag === f}
                onFocus={() => dispatch({ type: 'pad', open: false })}
                onChange={() => dispatch({ type: 'flag', flag: f })}
              />
              <span className="flag-disc">
                {!f && (
                  <svg className="flag-x" viewBox="0 0 24 24" width="12" height="12" aria-hidden="true">
                    <path
                      d="M7 7l10 10M17 7L7 17"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              </span>
            </label>
          ))}
        </fieldset>
      </div>
      {/* Where a flag is picked is where its name is thought of; an entry with none is a row shorter. */}
      {flag && flags && (
        <NavRow label="Edit Flags" value={<bdi>{flagLabel(flag, names)}</bdi>} onClick={() => push('flags')} />
      )}
    </>
  );
}

/** How often it comes, and what that means for the register. */
export function EntryRepeat({ entry }: { entry: Entry }) {
  const { lists, original, schedule, once, dispatch } = entry;
  const { date, repeat } = entry.form;
  return (
    <>
      {/* Desktop's frequency column: a new transaction can repeat, and a scheduled one changes how often. */}
      {(!original || schedule) && (
        <div className="ios-group with-icons">
          <label className="ios-row">
            <span className="ios-row-icon">
              <Icon name="repeat" />
            </span>
            <span className="ios-row-label">Repeat</span>
            <span className="ios-row-value">{repeat ? FREQUENCY_NAMES[repeat] : 'Never'}</span>
            <svg className="ios-chevron" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
              <path
                d="M8 9l4-4 4 4M8 15l4 4 4-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <select
              className="ios-overlay"
              value={repeat ?? ''}
              onFocus={() => dispatch({ type: 'pad', open: false })}
              onChange={(e) =>
                dispatch({ type: 'repeat', repeat: (e.currentTarget.value || null) as Frequency | null, once })
              }
              aria-label="Repeat"
            >
              {!schedule && <option value="">Never</option>}
              {/* "Once" is for a new transaction dated ahead, or a schedule that already is one. */}
              {FREQUENCIES.filter((f) => f !== 'Once' || once !== 'no' || schedule?.frequency === 'Once').map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_NAMES[f]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {!schedule && repeat && repeat !== 'Once' && (
        <p className="ios-footnote">YNAB4 enters it in the register on each date it comes, from the date above on.</p>
      )}
      {once !== 'no' && repeat === 'Once' && <p className="ios-footnote">{waitsUntil(date, lists.currency)}</p>}
      {once !== 'no' && !repeat && (
        <p className="ios-footnote">{countsNow('To wait for its date, set Repeat to Once.')}</p>
      )}
    </>
  );
}
