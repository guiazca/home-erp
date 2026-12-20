import type { ButtonHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  /** Disables the button and shows what is happening. */
  busy?: boolean;
  busyLabel?: string;
  'data-testid'?: string;
};

export function Button({ variant = 'primary', busy, busyLabel = 'A guardar…', className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const classes = [variant === 'primary' ? '' : variant, className ?? ''].join(' ').trim() || undefined;
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? busyLabel : children}
    </button>
  );
}
