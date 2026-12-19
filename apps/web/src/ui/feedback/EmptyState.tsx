import type { ReactNode } from 'react';

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="card empty">
      <p>{title}</p>
      {children && <p className="small">{children}</p>}
    </div>
  );
}
