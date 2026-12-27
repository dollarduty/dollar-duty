// A transaction for review (entered by a schedule, imported, or matched), marked as new YNAB marks it: a blue "i" in
// its own column (the register's second, as new YNAB's), that opens Approve and Reject (Unmatch for a matched pair). Its words, on hover and to a
// screen reader, are the phone's (engine/words/review.ts). It replaces the line under each row the register had.
import { useRef, useState } from 'react';
import type { Change } from '../../engine/budget/changes';
import type { Transaction } from '../../engine/budget/model';
import { unmatchChange } from '../../engine/edit';
import { approvable, REVIEW, rejectable } from '../../engine/words/review';
import { Icon, Menu, Popover } from '../kit';

export function ReviewMark({ t, keep }: { t: Transaction; keep: (c: Change) => boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!t.review) return null;
  const words = REVIEW[t.review];
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="dd-review"
        aria-label={words}
        title={words}
        aria-haspopup="menu"
        onClick={() => setOpen(true)}
      >
        <Icon name="info-fill" size={16} />
      </button>
      {approvable(t) && (
        <Popover triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom start">
          <Menu
            label={words}
            items={[
              { name: 'approve', text: 'Approve' },
              rejectable(t) ? { name: 'reject', text: 'Reject' } : { name: 'unmatch', text: 'Unmatch' },
            ]}
            onMenuSelect={(name) => {
              setOpen(false);
              // Desktop's Reject deletes it; Undo brings it back. A matched pair is unmatched instead.
              keep(name === 'approve' ? { approve: t.id } : name === 'reject' ? { remove: t.id } : unmatchChange(t.id));
            }}
          />
        </Popover>
      )}
    </>
  );
}
