import type { ReactNode } from 'react';

/** A short status word (paid, overdue, archived) with its tone; the text carries the meaning, not the colour. */
export function Badge({
  tone = 'neutral',
  children,
  'data-testid': testId,
}: {
  tone?: 'neutral' | 'positive' | 'negative' | 'warning' | 'info';
  children: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <span className={`badge badge--${tone}`} data-testid={testId}>
      {children}
    </span>
  );
}
