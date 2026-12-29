import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '../../ui';
import type { CleanupCriteriaView } from './api';
import { MailTrashConfirm } from './MailTrashConfirm';

/** Limpeza em lote por remetente, idade e anexos grandes: escolher, pré-visualizar e só depois confirmar. */
export function MailBatchCleanup({ accountId }: { accountId: string }) {
  const { t } = useTranslation('mail');
  const [sendersText, setSendersText] = useState('');
  const [olderThanDays, setOlderThanDays] = useState('');
  const [onlyLargeAttachments, setOnlyLargeAttachments] = useState(false);

  const daysText = olderThanDays.trim();
  const days = /^\d{1,4}$/.test(daysText) ? parseInt(daysText, 10) : 0;
  const daysValid = daysText === '' || (days >= 1 && days <= 3650);
  const senders = sendersText
    .split(',')
    .map((sender) => sender.trim())
    .filter((sender) => sender.length > 0);
  const criteria: CleanupCriteriaView = {
    senders: senders.length > 0 ? senders : undefined,
    olderThanDays: days >= 1 ? days : undefined,
    onlyLargeAttachments: onlyLargeAttachments || undefined,
  };
  const key = JSON.stringify(criteria);

  return (
    <section className="section-gap-sm" aria-labelledby="mail-cleanup-title">
      <h3 id="mail-cleanup-title">{t('cleanup.title')}</h3>
      <p className="muted small">{t('cleanup.intro')}</p>
      <div className="section-gap-sm">
        <label>
          <span>{t('cleanup.senders')}</span>
          <input type="text" value={sendersText} onChange={(event) => setSendersText(event.target.value)} />
        </label>
        <label>
          <span>{t('cleanup.olderThanDays')}</span>
          <input type="number" min={1} max={3650} value={olderThanDays} onChange={(event) => setOlderThanDays(event.target.value)} />
        </label>
        <Checkbox label={t('cleanup.onlyLargeAttachments')} checked={onlyLargeAttachments} onChange={setOnlyLargeAttachments} />
      </div>
      {/* An invalid age must not be dropped in silence: without it the cleanup would take newer messages too. */}
      {!daysValid && <p role="alert">{t('cleanup.daysInvalid')}</p>}
      {daysValid && key === '{}' && <p className="muted small">{t('cleanup.chooseFirst')}</p>}
      {/* The key drops a preview made for other criteria. */}
      {daysValid && key !== '{}' && <MailTrashConfirm key={key} accountId={accountId} criteria={criteria} label={t('cleanup.submit')} />}
    </section>
  );
}
