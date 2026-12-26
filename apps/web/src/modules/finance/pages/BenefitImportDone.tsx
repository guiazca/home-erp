import { useTranslation } from 'react-i18next';
import { Alert, Button } from '../../../ui';
import { LineList, type NotImported } from './import-outcome';

type BenefitImportDoneProps = {
  imported: number;
  notImported: NotImported[];
  /** Sent lines the answer does not account for (WEB-11-02). */
  unanswered: number;
  canRetry: boolean;
  onRetry: () => void;
  onClose: () => void;
};

/** The result of a confirmation: what was imported, what was not and why. */
export function BenefitImportDone({ imported, notImported, unanswered, canRetry, onRetry, onClose }: BenefitImportDoneProps) {
  const { t } = useTranslation('benefits');
  return (
    <div className="card form-card">
      <Alert tone={notImported.length ? 'warning' : 'info'}>
        {t('import.done', { imported, notImported: notImported.length })}
        {unanswered > 0 && <p>{t('import.unanswered', { count: unanswered })}</p>}
        {notImported.length > 0 && <LineList label={t('import.notImportedLines')} lines={notImported} />}
      </Alert>
      {canRetry && <Button onClick={onRetry}>{t('import.retry')}</Button>}
      <Button onClick={onClose}>{t('import.close')}</Button>
    </div>
  );
}
