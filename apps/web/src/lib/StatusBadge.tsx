export function StatusBadge({ status, masculine = false }: { status: string; masculine?: boolean }) {
  if (status === 'ACTIVE') return null;
  const label = status === 'ARCHIVED' ? (masculine ? 'Arquivado' : 'Arquivada') : masculine ? 'Encerrado' : 'Encerrada';
  return (
    <span className="badge badge--warning" title="Não aceita novos movimentos; o histórico mantém-se">
      {label}
    </span>
  );
}
