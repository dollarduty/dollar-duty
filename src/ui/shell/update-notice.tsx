// The phone's small, non-blocking notice while a new build waits: one line above the dock, with a Reopen action.
// It never reloads on its own; only the person's tap reloads the page to take over the waiting build. Closed, it stays
// away until the app is next opened; Settings keeps the line and its Reopen.
import { useState } from 'react';
import { UPDATE_READY_WORDS, UPDATE_REOPEN_LABEL, reopenApp, useUpdateReady } from '../../views/update';
import { ToastClose } from './toast-close';

/** Kept outside the component: the notice unmounts while Settings is open. */
let putAway = false;

export function UpdateNotice() {
  const ready = useUpdateReady();
  const [closed, setClosed] = useState(putAway);
  if (!ready || closed) return null;
  return (
    <div className="toast update-ready" role="status">
      <span className="toast-words">{UPDATE_READY_WORDS}</span>
      <button type="button" className="toast-action" onClick={reopenApp}>
        {UPDATE_REOPEN_LABEL}
      </button>
      <ToastClose
        onClose={() => {
          putAway = true;
          setClosed(true);
        }}
      />
    </div>
  );
}
