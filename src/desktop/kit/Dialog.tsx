// A dialog: a card over the dimmed page with its title and a close button (react-aria's Modal: focus stays inside,
// Escape or a click outside closes it), and Confirm, a question hung from the control that asked it, with Cancel and a
// primary OK.
import type { ReactNode, RefObject } from 'react';
import { Dialog as AriaDialog, Modal, ModalOverlay } from 'react-aria-components';
import { Button, IconButton } from './Button';
import { Popover } from './Popover';
import { Paragraph, Stack } from './Text';

export function Dialog({
  title,
  width = 600,
  className,
  onClose,
  children,
}: {
  title: string;
  width?: number;
  /** For a dialog laid out by its own rules: a head that stays, a body that scrolls. */
  className?: string;
  /** Without it the dialog stays open: for a crash, which waits for Reload or a report. */
  onClose?: () => void;
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      isOpen
      isDismissable={!!onClose}
      isKeyboardDismissDisabled={!onClose}
      onOpenChange={(open) => !open && onClose?.()}
      className="k-overlay"
    >
      <Modal className="k-modal" style={{ width }}>
        <AriaDialog aria-label={title} className={className ? `k-dialog ${className}` : 'k-dialog'}>
          <Stack row align="center" className="k-dialog-head">
            <h2 className="k-dialog-title">{title}</h2>
            {onClose && <IconButton icon="close" label="Close" size={12} onPress={onClose} />}
          </Stack>
          {children}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

/** The budget chooser's and its forms' card on the dimmed app, with a head of its own (desktop/app/launch.css draws it). With
 *  onClose, Escape and a click outside close it; without (no budget open) it stays, as there is nothing to go back to. */
export function LaunchOverlay({
  label,
  onClose,
  width = 460,
  children,
}: {
  label: string;
  onClose?: () => void;
  width?: number;
  children: ReactNode;
}) {
  return (
    <ModalOverlay
      isOpen
      isDismissable={!!onClose}
      isKeyboardDismissDisabled={!onClose}
      onOpenChange={(open) => !open && onClose?.()}
      className="k-overlay"
    >
      <Modal className="k-modal" style={{ width }}>
        <AriaDialog aria-label={label} className="dd-launch-card">
          {children}
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

export function Confirm({
  triggerRef,
  message,
  okText = 'OK',
  other,
  onConfirm,
  onCancel,
}: {
  triggerRef: RefObject<HTMLElement | null>;
  message: string;
  okText?: string;
  /** A safer way out, between Cancel and OK. */
  other?: { text: string; onPress: () => void };
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Popover
      modal
      triggerRef={triggerRef}
      isOpen
      onOpenChange={(open) => !open && onCancel()}
      placement="bottom end"
      className="k-confirm"
    >
      <AriaDialog aria-label={message} className="k-confirm-body">
        <Paragraph>{message}</Paragraph>
        <Stack row justify="flex-end" gap={8}>
          <Button onPress={onCancel}>Cancel</Button>
          {other && <Button onPress={other.onPress}>{other.text}</Button>}
          <Button variant="primary" autoFocus onPress={onConfirm}>
            {okText}
          </Button>
        </Stack>
      </AriaDialog>
    </Popover>
  );
}
