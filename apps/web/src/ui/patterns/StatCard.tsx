import type { ReactNode } from 'react';

export function StatCard({
  label,
  value,
  hint,
  tone,
  'data-testid': testId,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'positive' | 'negative';
  'data-testid'?: string;
}) {
  return (
    <div className="card" data-testid={testId}>
      <div className="stat__label">{label}</div>
      <div className={`stat__value ${tone ?? ''}`}>{value}</div>
      {hint && <div className="stat__hint">{hint}</div>}
    </div>
  );
}
