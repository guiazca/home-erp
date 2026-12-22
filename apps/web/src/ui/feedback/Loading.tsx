import { useTranslation } from 'react-i18next';

export function Loading({ label }: { label?: string }) {
  const { t } = useTranslation('common');
  return (
    <div className="empty" role="status">
      {label ?? t('loading')}
    </div>
  );
}
