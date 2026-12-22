import type { ReactNode } from 'react';

/** A message in a tone. Errors are announced as alerts; warnings and information as status. */
export function Alert({
  tone = 'error',
  children,
}: {
  tone?: 'error' | 'warning' | 'info';
  children: ReactNode;
}) {
  return (
    <div className={`alert alert--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
