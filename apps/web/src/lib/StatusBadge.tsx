import i18next from '../i18n';

export function StatusBadge({ status, masculine = false }: { status: string; masculine?: boolean }) {
  if (status === 'ACTIVE') return null;
  const gender = masculine ? 'masculine' : 'feminine';
  const label =
    status === 'ARCHIVED'
      ? i18next.t(`closed.archived.${gender}`, { ns: 'labels' })
      : i18next.t(`closed.ended.${gender}`, { ns: 'labels' });
  return (
    <span className="badge badge--warning" title={i18next.t('closed.hint', { ns: 'labels' })}>
      {label}
    </span>
  );
}
