import type { ButtonHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  /** Disables the button and shows what is happening. */
  busy?: boolean;
  busyLabel?: string;
  'data-testid'?: string;
};

export function Button({ variant = 'primary', busy, busyLabel, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const { t } = useTranslation('common');
  const classes = [variant === 'primary' ? '' : variant, className ?? ''].join(' ').trim() || undefined;
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? (busyLabel ?? t('saving')) : children}
    </button>
  );
}
