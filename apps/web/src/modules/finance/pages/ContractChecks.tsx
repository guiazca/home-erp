import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me, type Transaction } from '../../../lib/api';
import { AUDIT_STATUS, type AuditResult, type ContractBill, type ContractItem } from '../../../lib/contracts';
import { formatDate, formatMoney } from '../../../lib/format';
import { amountRule, readDecimal, toApiDecimal } from '../../../lib/amount';
import { Alert, Button, ConfirmDialog, ErrorAlert, MoneyField } from '../../../ui';
import { BillSettlement } from './BillSettlement';
import { canWrite } from '../../../lib/permissions';
import { useContractRefresh } from './contract-refresh';
import { DebitSelect, useDebitOptions, type DebitPaging } from './DebitSelect';
import { queryKeys } from '../../../lib/query-keys';

export function Checks({ me, contract }: { me: Me; contract: ContractItem }) {
  const { t } = useTranslation('contracts');
  const locale = me.household.locale;
  const [billId, setBillId] = useState('');
  const [debitId, setDebitId] = useState('');
  const { options, error: debitsError, paging } = useDebitOptions(contract.currency);
  // Bills page by page (DE-12): a contract with many bills must still reach every one.
  const bills = useInfiniteQuery({
    queryKey: queryKeys.contractBills.ofContract(contract.id),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: ContractBill[]; nextCursor: string | null }>(
        pageParam
          ? `/finance/contracts/${contract.id}/bills?cursor=${encodeURIComponent(pageParam)}`
          : `/finance/contracts/${contract.id}/bills`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const billList = bills.data?.pages.flatMap((p) => p.items);

  return (
    <section className="card" style={{ marginTop: 'var(--space-4)' }} aria-label={t('checks.aria', { name: contract.name })}>
      <h2>{t('checks.title', { name: contract.name })}</h2>
      <ErrorAlert error={bills.error ?? debitsError} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="ck-bill">{t('checks.withBill')}</label>
          <select
            id="ck-bill"
            value={billId}
            onChange={(e) => {
              setBillId(e.target.value);
              setDebitId('');
            }}
          >
            <option value="">{billList?.length === 0 ? t('checks.noBills') : t('checks.chooseBill')}</option>
            {(billList ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {formatDate(b.periodEnd, locale)} · {formatMoney(b.totalAmount, b.currency, locale)}
              </option>
            ))}
          </select>
          {bills.hasNextPage && (
            <Button
              variant="secondary"
              className="small"
              style={{ marginTop: 'var(--space-2)' }}
              disabled={bills.isFetchingNextPage}
              onClick={() => void bills.fetchNextPage()}
            >
              {t('checks.moreBills')}
            </Button>
          )}
        </div>
        {!billId && (
          <DebitSelect
            id="ck-debit"
            label={t('checks.debitWithoutBill')}
            value={debitId}
            onChange={setDebitId}
            options={options}
            locale={locale}
            paging={paging}
          />
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('checks.hint')}
      </p>
      {billId && (
        <AuditPanel
          key={billId}
          path={`/finance/bills/${billId}/audit`}
          locale={locale}
          billId={billId}
          options={options}
          paging={paging}
          writable={canWrite(me)}
        />
      )}
      {!billId && debitId && (
        <AuditPanel
          key={debitId}
          path={`/finance/contracts/${contract.id}/debits/${debitId}/audit`}
          locale={locale}
          options={options}
          paging={paging}
          writable={canWrite(me)}
        />
      )}
    </section>
  );
}

/** Payments of a bill, with or without a contract: the bill is audited on its own (FIN-018). */
export function BillPayments({
  billId,
  currency,
  locale,
  writable,
}: {
  billId: string;
  currency: string;
  locale: string;
  writable: boolean;
}) {
  const { options, error, paging } = useDebitOptions(currency);
  return (
    <div className="stack">
      <ErrorAlert error={error} />
      <AuditPanel
        path={`/finance/bills/${billId}/audit`}
        locale={locale}
        billId={billId}
        options={options}
        paging={paging}
        writable={writable}
      />
    </div>
  );
}

function AuditPanel({
  path,
  locale,
  billId,
  options,
  paging,
  writable,
}: {
  path: string;
  locale: string;
  billId?: string;
  options: Transaction[];
  paging: DebitPaging;
  writable: boolean;
}) {
  const { t } = useTranslation('contracts');
  const refresh = useContractRefresh();
  const [toLink, setToLink] = useState('');
  const [share, setShare] = useState('');
  // The payment whose unlink the user is confirming, with its reason (FIN-27).
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const audit = useQuery<AuditResult>({ queryKey: queryKeys.contractAudit.one(path), queryFn: () => api.get<AuditResult>(path) });
  const record = useMutation({ mutationFn: () => api.post<AuditResult>(path), onSuccess: refresh });
  const link = useMutation({
    mutationFn: (transactionId: string) => {
      // The panel renders nothing without the audit data; a missing one must not be sent as a payment.
      const currency = audit.data?.currency;
      if (!currency) return Promise.reject(new Error('audit not loaded'));
      return api.post(`/finance/bills/${billId}/payments`, {
        transactionId,
        amount: share ? toApiDecimal(share, amountRule(currency)) : undefined,
      });
    },
    onSuccess: () => {
      setToLink('');
      setShare('');
      record.reset();
      refresh();
    },
  });
  const unlink = useMutation({
    mutationFn: (v: { transactionId: string; reason: string }) =>
      api.del(`/finance/bills/${billId}/payments/${v.transactionId}`, { reason: v.reason }),
    onSuccess: () => {
      record.reset();
      refresh();
    },
  });

  if (audit.isLoading) return <p className="empty small">{t('audit.comparing')}</p>;
  if (!audit.data) return <ErrorAlert error={audit.error} />;
  const r = audit.data;
  // WEB-05-09: a status the catalogue does not know shows a neutral label instead of breaking the screen.
  const knownStatus: Partial<Record<string, { label: string; badge: string }>> = AUDIT_STATUS;
  const status = knownStatus[r.status] ?? { label: t('audit.unknownStatus'), badge: 'badge--neutral' };
  const money = (v: string | null) => (v === null ? '—' : formatMoney(v, r.currency, locale));
  const shareReadable = share === '' || readDecimal(share, amountRule(r.currency)).ok;
  const linked = new Set(r.payments.map((p) => p.transactionId));
  const linkable = options.filter((tx) => !linked.has(tx.id));
  // Only what the selector shows can be linked, even before its reset lands.
  const chosen = linkable.some((tx) => tx.id === toLink) ? toLink : '';

  return (
    <div className="stack">
      <ErrorAlert error={record.error ?? link.error ?? unlink.error} />
      <div className="grid grid--stats">
        <div>
          <div className="stat__label">{t('audit.contracted')}</div>
          <div className="stat__value">{money(r.contracted)}</div>
        </div>
        <div>
          <div className="stat__label">{t('audit.billed')}</div>
          <div className="stat__value">{money(r.billed)}</div>
        </div>
        <div>
          <div className="stat__label">{t('audit.debited')}</div>
          <div className="stat__value">{money(r.debited)}</div>
        </div>
      </div>
      <div>
        <span className={`badge ${status.badge}`}>{status.label}</span>
      </div>
      {r.findings
        // With a bill, the settlement panel below asks the question itself.
        .filter((finding) => !(billId && finding.type === 'SETTLEMENT_PENDING'))
        .map((finding, index) => (
          // The position: two findings of one type are possible (WEB-05-11).
          <Alert tone="warning" key={index}>
            <strong>{finding.title}.</strong> {finding.explanation}
          </Alert>
        ))}
      {billId && <BillSettlement billId={billId} locale={locale} writable={writable} />}
      {r.notes.map((note, index) => (
        <p className="small muted" style={{ margin: 0 }} key={index}>
          {note}
        </p>
      ))}

      {billId && (
        <>
          {r.payments.map((p) => (
            <div className="spread" key={p.transactionId}>
              <span className="small">
                {formatDate(p.date, locale)} · {p.description} · {money(p.amount)}
                {p.debitTotal && p.debitTotal !== p.amount ? t('audit.debitOf', { amount: money(p.debitTotal) }) : ''} ·{' '}
                {p.accounts.join(' + ')}
              </span>
              {writable && (
                <Button variant="secondary" disabled={unlink.isPending} onClick={() => setUnlinking(p.transactionId)}>
                  {t('audit.unlink')}
                </Button>
              )}
            </div>
          ))}
          {unlinking && (
            <ConfirmDialog
              title={t('unlinkDialog.title')}
              confirmLabel={t('unlinkDialog.confirm')}
              danger
              reasonLabel={t('unlinkDialog.reason')}
              onCancel={() => setUnlinking(null)}
              onConfirm={(reason) => {
                const transactionId = unlinking;
                setUnlinking(null);
                unlink.mutate({ transactionId, reason });
              }}
            >
              <p>{t('unlinkDialog.body')}</p>
            </ConfirmDialog>
          )}
          {writable && (
            <div className="form-row">
              <DebitSelect
                id="ck-link"
                label={t('audit.linkDebit')}
                value={toLink}
                onChange={setToLink}
                options={linkable}
                locale={locale}
                paging={paging}
              />
              <MoneyField
                currency={r.currency}
                label={t('audit.share')}
                value={share}
                onChange={setShare}
                placeholder={t('audit.sharePlaceholder')}
                hint={t('audit.shareHint')}
              />
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <Button variant="secondary" disabled={!chosen || !shareReadable || link.isPending} onClick={() => link.mutate(chosen)}>
                  {t('audit.linkButton')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="row">
        {/* Também fecha alertas que deixaram de se verificar, por isso fica sempre disponível. */}
        {writable && (
          <Button disabled={record.isPending} onClick={() => record.mutate()}>
            {t('audit.update')}
          </Button>
        )}
        {record.data?.alerts && (
          <span className="small muted" role="status">
            {record.data.alerts.created + record.data.alerts.reopened > 0
              ? t('audit.alertsNew', { count: record.data.alerts.created + record.data.alerts.reopened })
              : record.data.alerts.closed > 0
                ? t('audit.alertsClosed', { count: record.data.alerts.closed })
                : t('audit.noChanges')}
          </span>
        )}
      </div>
    </div>
  );
}
