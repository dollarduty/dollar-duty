import type { ReactNode } from 'react';
import { ToastClose } from './toast-close';

/** A sign-in error across the top of the landing page: a flush, square red strip with an alert glyph, the words and a close button. */
export function ErrorBanner({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) {
  return (
    <div className="banner error" role="alert">
      <svg className="banner-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 5h2v7h-2V7Zm0 9h2v2h-2v-2Z"
          fill="currentColor"
          fillRule="evenodd"
        />
      </svg>
      <span className="banner-words">{children}</span>
      <ToastClose onClose={onDismiss} />
    </div>
  );
}
