import type { ReactNode } from 'react';

export function StatCard({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'positive' | 'negative';
}) {
  return (
    <div className="card">
      <div className="stat__label">{label}</div>
      <div className={`stat__value ${tone ?? ''}`}>{value}</div>
      {hint && <div className="stat__hint">{hint}</div>}
    </div>
  );
}
