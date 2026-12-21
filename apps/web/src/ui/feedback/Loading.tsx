import { useTranslation } from 'react-i18next';

export function Loading({ label, 'data-testid': testId }: { label?: string; 'data-testid'?: string }) {
  const { t } = useTranslation('common');
  return (
    <div className="empty" role="status" data-testid={testId}>
      {label ?? t('loading')}
    </div>
  );
}
