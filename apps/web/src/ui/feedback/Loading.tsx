export function Loading({ label = 'A carregar…' }: { label?: string }) {
  return (
    <div className="empty" role="status">
      {label}
    </div>
  );
}
