// What a report says under its chart (engine/words/reports.ts reportNotes): what was left out or is still to come.
import { Fragment } from 'react';
import type { reportNotes } from '../../engine/words/reports';
import { Money } from '../ui/Money';

type Note = ReturnType<typeof reportNotes>[number];

/** One note's words, its amounts drawn as money. */
export function NoteWords({ note }: { note: Note }) {
  return note.map((part, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a note's parts are in a fixed order
    <Fragment key={i}>
      {typeof part === 'string' ? <span>{part}</span> : <Money amount={part.amount} symbol />}
    </Fragment>
  ));
}

export function ReportNotes({ notes }: { notes: Note[] }) {
  if (!notes.length) return null;
  return (
    <div className="dd-trends-notes">
      {notes.map((note, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the notes are in a fixed order
        <p key={i} className="dd-report-note dd-trends-note">
          <NoteWords note={note} />
        </p>
      ))}
    </div>
  );
}
