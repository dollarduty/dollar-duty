import { useBack } from './back';
import { SlideUp } from './slide-up';

/** A confirmation from the bottom of the sheet, like UIAlertController's action sheet; `other` is a safer way out, offered below the action. */
export function ActionSheet({
  open,
  title,
  action,
  safe = false,
  other,
  onAction,
  onCancel,
}: {
  open: boolean;
  title?: string;
  action: string;
  /** The action takes nothing away for good, so it isn't red. */
  safe?: boolean;
  other?: { label: string; run: () => void };
  onAction: () => void;
  onCancel: () => void;
}) {
  useBack(open, onCancel);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap outside closes it; Cancel is the keyboard way out */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a tap outside closes it; Cancel is the keyboard way out */}
      {open && <div className="ios-action-backdrop" onClick={onCancel} />}
      <SlideUp open={open} className="ios-action-sheet">
        <div role="alertdialog" aria-modal="true" aria-label={action} className="ios-action-stack">
          <div className="ios-group">
            {title && <div className="ios-action-title">{title}</div>}
            <button type="button" className={`ios-row ${safe ? 'tinted' : 'destructive'}`} onClick={onAction}>
              {action}
            </button>
            {other && (
              <button type="button" className="ios-row tinted" onClick={other.run}>
                {other.label}
              </button>
            )}
          </div>
          <div className="ios-group">
            <button type="button" className="ios-row cancel" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      </SlideUp>
    </>
  );
}
