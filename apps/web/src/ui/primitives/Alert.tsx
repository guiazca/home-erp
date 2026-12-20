import type { ReactNode } from 'react';

/** A message in a tone. Errors are announced as alerts; warnings and information as status. */
export function Alert({
  tone = 'error',
  children,
  'data-testid': testId,
}: {
  tone?: 'error' | 'warning' | 'info';
  children: ReactNode;
  'data-testid'?: string;
}) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'} data-testid={testId}>
      {children}
    </div>
  );
}
