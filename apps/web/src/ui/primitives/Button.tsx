import type { ButtonHTMLAttributes } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  /** Disables the button. Shows busyLabel while busy; without one, the button keeps its own text. */
  busy?: boolean;
  busyLabel?: string;
};

export function Button({
  variant = 'primary',
  busy,
  busyLabel,
  className,
  children,
  disabled,
  type = 'button',
  onClick,
  ...rest
}: ButtonProps) {
  const classes = [variant === 'primary' ? '' : variant, className ?? ''].join(' ').trim() || undefined;
  return (
    <button
      {...rest}
      type={type}
      // The second click of a double click must not send the form again (detail is 0 for the keyboard).
      onClick={(e) => {
        if (type === 'submit' && e.detail > 1) e.preventDefault();
        else onClick?.(e);
      }}
      className={classes}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy ? (busyLabel ?? children) : children}
    </button>
  );
}
