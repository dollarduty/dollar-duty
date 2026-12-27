// The app opened without Dropbox, so the figures are the ones saved on this phone: said once, over them, until it is
// closed or a sync gets through. The quiet line under the month goes on saying it after that (sync-status.tsx).
import type { Status } from '../../../engine/budget/session';
import { agoLabel } from '../../../engine/words/since';

export const saysOffline = ({ problem }: Status) => problem?.kind === 'offline' || problem?.kind === 'transport';

export function OfflineNotice({ status, onClose }: { status: Status; onClose: () => void }) {
  return (
    <div className="offline-notice" role="alert">
      <p>
        <strong>{status.problem?.kind === 'offline' ? 'No internet access' : 'Can’t reach Dropbox'}</strong>
        {status.lastSync
          ? `These numbers are from the last sync, ${agoLabel(status.lastSync)}.`
          : 'These numbers are the ones saved on this phone.'}
      </p>
      <button type="button" aria-label="Dismiss" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
