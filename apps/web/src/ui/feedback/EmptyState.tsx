import type { ReactNode } from 'react';

export function EmptyState({ title, children, 'data-testid': testId }: { title: string; children?: ReactNode; 'data-testid'?: string }) {
  return (
    <div className="card empty" data-testid={testId}>
      <p>{title}</p>
      {children && <p className="small">{children}</p>}
    </div>
  );
}
