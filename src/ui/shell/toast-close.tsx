/** The close button every pop-up notice has (toast.tsx, update-notice.tsx), so none has to be waited out or acted on. */
export function ToastClose({ onClose }: { onClose: () => void }) {
  return (
    <button type="button" className="toast-close" aria-label="Close" onClick={onClose}>
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    </button>
  );
}
