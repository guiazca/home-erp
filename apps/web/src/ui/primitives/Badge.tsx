import type { ReactNode } from 'react';

/** A short status word (paid, overdue, archived) with its tone; the text carries the meaning, not the colour. */
export function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'info';
  children: ReactNode;
}) {
  return (
    <span className={`badge badge--${tone}`}>
      {children}
    </span>
  );
}
