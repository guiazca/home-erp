import { useEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import i18next from '../../../i18n';
import { api, type PreviewRecord } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import { useCursorPaging } from '../../../lib/use-cursor-paging';
import { Alert, useFocusOnOpen } from '../../../ui';
import { reasonText, type Reason } from '../../../lib/problem-text';
import { queryKeys } from '../../../lib/query-keys';

type PastLine = PreviewRecord & {
  destination: {
    imported: boolean;
    transaction: { id: string; status: string } | null;
    /** Why the last confirmation did not import the line; null when none was stored. */
    refusal?: { kind: 'REFUSED' | 'SKIPPED'; reason: Reason | null } | null;
  };
};
interface PastBatch {
  account: { currency: string } | null;
  records: PastLine[];
  nextCursor: string | null;
}

const destinationText = ({ imported, transaction, refusal }: PastLine['destination']): string => {
  const t = (key: string, options?: object) => i18next.t(`destination.${key}`, { ns: 'imports', ...options });
  if (!imported) {
    if (!refusal) return t('notImported');
    const label = refusal.kind === 'REFUSED' ? t('refused') : t('skipped');
    return refusal.reason ? t('withReason', { label, reason: reasonText(refusal.reason) }) : label;
  }
  if (!transaction) return t('importedWithoutTransaction');
  const state = transaction.status === 'CANCELLED' ? t('cancelled') : t('notCancelled');
  return t('imported', { id: transaction.id, state });
};

/**
 * Old batches may keep the currency cell as the file wrote it. Anything that is
 * not shaped like a code is shown as stored: never converted, never assumed.
 */
const amountText = (amount: string, currency: string, locale: string): string =>
  /^[A-Za-z]{3}$/.test(currency) ? formatMoney(amount, currency, locale) : `${amount} ${currency}`;

/** Where each line of a past import went. Read only. */
export function ImportBatchLines({
  batchId,
  locale,
  baseCurrency,
  onClose,
}: {
  batchId: string;
  locale: string;
  baseCurrency: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('imports');
  const paging = useCursorPaging(batchId);
  const batch = useQuery<PastBatch>({
    queryKey: queryKeys.imports.lines(batchId, paging.cursor),
    queryFn: () =>
      api.get<PastBatch>(`/finance/imports/${batchId}/preview${paging.cursor ? `?cursor=${encodeURIComponent(paging.cursor)}` : ''}`),
    // Keep the page on screen while the next one loads, so the list does not vanish between pages (WEB-06-21).
    placeholderData: keepPreviousData,
  });
  // A line cursor that no longer exists answers an empty page: start again from the first page.
  const lineCursorGone = paging.cursor !== null && batch.data !== undefined && batch.data.records.length === 0;
  const [restarted, setRestarted] = useState(false);
  const resetLines = paging.reset;
  useEffect(() => {
    if (!lineCursorGone) return;
    resetLines();
    setRestarted(true);
  }, [lineCursorGone, resetLines]);
  // Opened from «Ver linhas» in the history: the focus goes to the title, and back to the button when closed.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <div className="stack">
      <h3 ref={heading} tabIndex={-1}>
        {t('lines.title')}
      </h3>
      <p className="small muted">{t('lines.explanation')}</p>
      {restarted && <Alert tone="info">{t('lines.restarted')}</Alert>}
      {batch.isPending && <p role="status">{t('lines.loading')}</p>}
      {batch.isError && (
        <div className="alert alert--error" role="alert">
          {t('lines.error')}
        </div>
      )}
      {batch.data && (
        <ul aria-label={t('lines.listLabel')}>
          {batch.data.records.map((r) => (
            <li key={r.id}>
              {t('lines.record', {
                lineNumber: r.lineNumber,
                date: r.date ? formatDate(r.date, locale) : '—',
                description: r.description ?? '—',
                amount: r.amount ? amountText(r.amount, r.currency ?? batch.data.account?.currency ?? baseCurrency, locale) : '—',
                destination: destinationText(r.destination),
              })}
            </li>
          ))}
        </ul>
      )}
      {(paging.cursor || batch.data?.nextCursor) && (
        <div className="form-row" style={{ justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          {paging.cursor && (
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setRestarted(false);
                paging.reset();
              }}
            >
              {t('lines.firstPage')}
            </button>
          )}
          {batch.data?.nextCursor && (
            <button
              type="button"
              onClick={() => {
                setRestarted(false);
                paging.goTo(batch.data?.nextCursor ?? null);
              }}
            >
              {t('lines.nextPage')}
            </button>
          )}
        </div>
      )}
      <button type="button" className="secondary" onClick={onClose}>
        {t('lines.close')}
      </button>
    </div>
  );
}
