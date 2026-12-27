// A memo shown as text, with its http(s) URLs as links (engine/words/memo-links.ts). Links open in a new tab and
// stop clicks and keys from reaching the register cell or scheduled row under them, which would open its editor.
import { Fragment } from 'react';
import { memoParts } from '../../engine/words/memo-links';

export function MemoText({ memo }: { memo: string | null | undefined }) {
  if (!memo) return null;
  const parts = memoParts(memo);
  if (!parts.some((p) => p.kind === 'link')) return <>{memo}</>;
  let at = 0;
  return (
    <>
      {parts.map((p) => {
        const key = at;
        at += p.text.length;
        return p.kind === 'link' ? (
          <a
            key={key}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            className="dd-memo-link"
            title={p.href}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {p.text}
          </a>
        ) : (
          <Fragment key={key}>{p.text}</Fragment>
        );
      })}
    </>
  );
}
