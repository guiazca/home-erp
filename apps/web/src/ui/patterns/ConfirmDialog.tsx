import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '../fields/TextField';
import { Button } from '../primitives/Button';
import { restoreFocus } from './restoreFocus';

const MIN_REASON = 3;

/**
 * Modal confirmation on the native <dialog>: focus is trapped and Escape
 * cancels. With `reasonLabel` the user must write why before confirming.
 */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  danger,
  busy,
  reasonLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** The confirmation is being sent: the button is disabled and Escape does not cancel it. */
  busy?: boolean;
  reasonLabel?: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation('common');
  const titleId = useId();
  const [reason, setReason] = useState('');
  // A required reason needs three characters: until then confirm stays off, and says why.
  const reasonShort = reasonLabel !== undefined && reason.trim().length < MIN_REASON;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    const opener = document.activeElement as HTMLElement | null;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    return () => restoreFocus(opener);
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"

      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onConfirm(reason.trim());
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
        {reasonLabel && (
          <TextField
            label={reasonLabel}
            value={reason}
            onChange={setReason}
            required
            minLength={MIN_REASON}
            maxLength={500}
            error={reasonShort && reason.trim() !== '' ? t('reasonTooShort') : undefined}
          />
        )}
        <div className="row">
          <Button type="submit" variant={danger ? 'danger' : 'primary'} busy={busy} disabled={reasonShort} busyLabel={t('confirming')}>
            {confirmLabel}
          </Button>
          {/* Like Escape: nothing closes the dialog while the confirmation is being sent (WEB-14-01). */}
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            {t('back')}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
