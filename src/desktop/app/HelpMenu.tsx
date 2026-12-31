// Help, at the title bar's end, as Actual's (desktop-client/src/components/HelpMenu.tsx): the help topics, opened at the
// docs page about this one, the keys, what each release changed, the AI assistant's setup prompt to copy, and the two
// ways to write to us. "?" opens it too.
import { useEffect, useRef, useState } from 'react';
import { HELP_WORDS, helpHref } from '../../views/help';
import { grouped, releases, releaseTitle, WHATS_NEW } from '../../views/whats-new';
import { Dialog, IconButton, Menu, Popover, Stack, Text, Tooltip } from '../kit';
import { isHelpKey } from '../model/menubar';
import { copySetupPrompt, type HelpCommand, helpItems } from './help-items';
import { FeedbackDialog, ReportDialog } from './ReportProblem';
import { ShortcutsDialog } from './Shortcuts';

function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title={WHATS_NEW} width={560} onClose={onClose}>
      <Stack style={{ gap: 20 }}>
        {releases().map((r) => (
          <Stack key={r.version} style={{ gap: 8, flexShrink: 0 }}>
            <Text style={{ fontWeight: 'var(--fw-semibold)' }}>{releaseTitle(r.version)}</Text>
            {grouped(r.changes).map((g) => (
              <div key={g.heading}>
                <Text style={{ color: 'var(--d-muted)' }}>{g.heading}</Text>
                <ul style={{ margin: '4px 0 0', paddingInlineStart: 18, lineHeight: 'var(--lh-prose)' }}>
                  {g.texts.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </Stack>
        ))}
      </Stack>
    </Dialog>
  );
}

export function HelpMenu({ page }: { page: string }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<Exclude<HelpCommand, 'topics' | 'copy-prompt'> | null>(null);
  const close = () => setDialog(null);

  // Not in a field, where "?" is typed, nor under a dialog or another menu.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (
        !isHelpKey(e) ||
        e.defaultPrevented ||
        (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable))
      )
        return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <Tooltip text={`${HELP_WORDS.help}  ?`}>
        <IconButton
          ref={trigger}
          icon="help"
          size={16}
          label={HELP_WORDS.help}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-keyshortcuts="?"
          onPress={() => setOpen(!open)}
        />
      </Tooltip>
      <Popover
        triggerRef={trigger}
        isOpen={open}
        onOpenChange={setOpen}
        placement="bottom end"
        style={{ minWidth: 200 }}
        toggles
      >
        <Menu
          label={HELP_WORDS.help}
          items={helpItems(releases().length > 0)}
          onMenuSelect={(n) => {
            setOpen(false);
            if (n === 'topics') window.open(helpHref(page), '_blank', 'noopener');
            else if (n === 'copy-prompt') void copySetupPrompt();
            else setDialog(n);
          }}
        />
      </Popover>
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={close} />}
      {dialog === 'whats-new' && <WhatsNewDialog onClose={close} />}
      {dialog === 'feedback' && <FeedbackDialog onClose={close} />}
      {dialog === 'report' && <ReportDialog onClose={close} />}
    </>
  );
}
