// A note typed in a popover, as Actual's Notes button edits one. Saving '' removes the note.
import { type RefObject, useState } from 'react';
import { Button, Popover, Stack } from '../kit';

export function NoteEditor({
  triggerRef,
  note,
  onSave,
  onClose,
}: {
  triggerRef: RefObject<HTMLElement | null>;
  note: string;
  onSave: (note: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(note);
  const save = () => {
    if (text.trim() !== note.trim()) onSave(text.trim());
    onClose();
  };
  return (
    <Popover
      modal
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(open) => !open && onClose()}
      placement="bottom start"
      style={{ padding: 10, width: 320 }}
    >
      <textarea
        // biome-ignore lint/a11y/noAutofocus: the popover opens to type the note
        autoFocus
        aria-label="Note"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save();
        }}
        style={{
          width: '100%',
          minHeight: 110,
          resize: 'vertical',
          font: 'inherit',
          padding: 8,
          borderRadius: 4,
          border: `1px solid var(--d-input-line)`,
          background: 'var(--d-card)',
          color: 'var(--d-text)',
        }}
      />
      <Stack style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
        <Button onPress={onClose}>Cancel</Button>
        <Button variant="primary" onPress={save}>
          Save
        </Button>
      </Stack>
    </Popover>
  );
}
