import type { ButtonHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  /** Disables the button. Shows busyLabel while busy; without one, the button keeps its own text. */
  busy?: boolean;
  busyLabel?: string;
};

export function Button({ variant = 'primary', busy, busyLabel, className, children, disabled, type = 'button', ...rest }: ButtonProps) {
  const classes = [variant === 'primary' ? '' : variant, className ?? ''].join(' ').trim() || undefined;
  return (
    <button {...rest} type={type} className={classes} disabled={disabled || busy} aria-busy={busy || undefined}>
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}
