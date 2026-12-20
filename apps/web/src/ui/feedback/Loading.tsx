export function Loading({ label = 'A carregar…', 'data-testid': testId }: { label?: string; 'data-testid'?: string }) {
  return (
    <div className="empty" role="status" data-testid={testId}>
      {label}
    </div>
  );
}
