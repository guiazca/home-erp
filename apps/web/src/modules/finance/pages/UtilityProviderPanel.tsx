import { useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type BillDetail, type BillHistoryItem, type BillVariance, type Me, type Provider } from '../../../lib/api';
import { formatDate, formatMoney, formatQuantity, signOf } from '../../../lib/format';
import { BillPayments } from './ContractChecks';
import { BillSettlement } from './BillSettlement';
import { ConsumptionPanel } from './ConsumptionPanel';
import { Alert, Button, ErrorAlert, QueryState } from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { BillForm } from './BillForm';
import { VarianceView } from './BillVarianceView';
import { VoidBillForm } from './VoidBillForm';
import { queryKeys } from '../../../lib/query-keys';

/** Faturas por página na lista do fornecedor (DE-12). */
const BILL_PAGE = 20;

interface BillListPage {
  items: BillHistoryItem[];
  nextCursor: string | null;
}

export function ProviderPanel({ provider, me, locale }: { provider: Provider; me: Me; locale: string }) {
  const { t } = useTranslation('utilities');
  const queryClient = useQueryClient();
  const [showBill, setShowBill] = useState(false);
  const [compareId, setCompareId] = useState('');
  const [againstId, setAgainstId] = useState('');
  const [settlementId, setSettlementId] = useState('');
  const [openBill, setOpenBill] = useState<{ id: string; currency: string } | null>(null);
  const [editId, setEditId] = useState('');
  const [voidId, setVoidId] = useState('');
  const edited = useQuery<BillDetail>({
    queryKey: queryKeys.bill.one(editId),
    queryFn: () => api.get<BillDetail>(`/finance/bills/${editId}`),
    enabled: editId !== '',
  });

  const history = useQuery<BillHistoryItem[]>({
    queryKey: queryKeys.billHistory.ofProvider(provider.id),
    queryFn: () => api.get<BillHistoryItem[]>(`/finance/bills/history/${provider.id}`),
  });
  const bills = history.data ?? [];
  const newestFirst = [...bills].reverse();

  // The navigable list: every bill of the provider, newest first, a page at a time (DE-12).
  const list = useInfiniteQuery({
    queryKey: queryKeys.billList.ofProvider(provider.id),
    queryFn: ({ pageParam }: { pageParam: string | null }) =>
      api.get<BillListPage>(
        `/finance/bills/list/${provider.id}?limit=${BILL_PAGE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last: BillListPage) => last.nextCursor,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  const variance = useQuery<BillVariance>({
    queryKey: queryKeys.billVariance.one(compareId, againstId),
    queryFn: () => api.get<BillVariance>(`/finance/bills/${compareId}/variance${againstId ? `?previousBillId=${againstId}` : ''}`),
    enabled: Boolean(compareId),
  });

  // Maior valor, só para dimensionar as barras. `Number(...)` aqui não é cálculo monetário:
  // o valor é só comparado e a largura da barra é uma percentagem aproximada. Nenhum total
  // nem saldo sai daqui; os montantes mostrados são formatados a partir da string original
  // (formatMoney). Inclui as linhas da lista, para que uma fatura antiga fora da janela não saia da barra.
  // eslint-disable-next-line no-restricted-syntax -- escala de barras, não é montante mostrado
  const maxTotal = Math.max(...bills.map((b) => Number(b.totalAmount)), ...rows.map((b) => Number(b.totalAmount)), 0);

  return (
    <>
      <div className="spread" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 style={{ margin: 0 }}>{provider.name}</h2>
        {canWrite(me) && (
          <Button variant={showBill ? 'secondary' : 'primary'} onClick={() => setShowBill(!showBill)}>
            {showBill ? t('cancel') : t('bills.register')}
          </Button>
        )}
      </div>

      {canWrite(me) && showBill && (
        <BillForm
          provider={provider}
          defaultCurrency={me.household.baseCurrency}
          onDone={() => {
            setShowBill(false);
            void queryClient.invalidateQueries({ queryKey: queryKeys.billHistory.ofProvider(provider.id) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.billList.ofProvider(provider.id) });
            void queryClient.invalidateQueries({ queryKey: queryKeys.billConsumption.ofProvider(provider.id) });
          }}
        />
      )}

      {!history.data ? (
        <QueryState query={history}>{() => null}</QueryState>
      ) : bills.length === 0 ? (
        <div className="card empty">
          <p>{t('bills.empty')}</p>
        </div>
      ) : (
        <>
          {list.isPending ? (
            <p className="small muted" role="status">
              {t('bills.loading')}
            </p>
          ) : list.isError && !list.data ? (
            <Alert>
              {t('bills.loadError')}{' '}
              <Button variant="secondary" className="small" onClick={() => void list.refetch()}>
                {t('bills.retry')}
              </Button>
            </Alert>
          ) : (
            <>
              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('bills.period')}</th>
                      <th className="num">{t('bills.total')}</th>
                      <th className="num">{t('bills.consumption')}</th>
                      <th className="num">{t('bills.averagePrice')}</th>
                      <th aria-label={t('bills.relativeCost')} style={{ width: '20%' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((b) => (
                      <tr key={b.id}>
                        <td>
                          {formatDate(b.periodStart, locale)} → {formatDate(b.periodEnd, locale)}
                        </td>
                        <td className="num">
                          {formatMoney(b.totalAmount, b.currency, locale)}
                          {b.voided && (
                            <div>
                              <span className="badge badge--info">{t('bills.voidedBadge')}</span>
                            </div>
                          )}
                          {b.totalAmount.startsWith('-') && (
                            <div>
                              <span className="badge badge--info">{t('bills.creditBadge')}</span>
                            </div>
                          )}
                          {b.hasSettlement && (
                            <div>
                              <Button
                                variant="secondary"
                                aria-expanded={settlementId === b.id}
                                onClick={() => setSettlementId(settlementId === b.id ? '' : b.id)}
                                aria-label={t('bills.settlementLabel', {
                                  status: signOf(b.pendingSettlement) > 0 ? t('bills.pendingSettlement') : t('bills.returnedAmounts'),
                                  date: formatDate(b.periodStart, locale),
                                })}
                              >
                                {signOf(b.pendingSettlement) > 0 ? t('bills.pendingSettlement') : t('bills.returnedAmounts')}
                              </Button>
                            </div>
                          )}
                          {!b.voided && (
                            <div>
                              <Button
                                variant="secondary"
                                aria-expanded={openBill?.id === b.id}
                                onClick={() => setOpenBill(openBill?.id === b.id ? null : { id: b.id, currency: b.currency })}
                                aria-label={t('bills.paymentsLabel', { date: formatDate(b.periodStart, locale) })}
                              >
                                {t('bills.payments')}
                              </Button>
                              {canWrite(me) && (
                                <>
                                  <Button
                                    variant="secondary"
                                    aria-expanded={editId === b.id}
                                    onClick={() => setEditId(editId === b.id ? '' : b.id)}
                                    aria-label={t('bills.editLabel', { date: formatDate(b.periodStart, locale) })}
                                  >
                                    {t('bills.edit')}
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    aria-expanded={voidId === b.id}
                                    onClick={() => setVoidId(voidId === b.id ? '' : b.id)}
                                    aria-label={t('bills.voidLabel', { date: formatDate(b.periodStart, locale) })}
                                  >
                                    {t('bills.void')}
                                  </Button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="num">
                          {b.consumption ? `${formatQuantity(b.consumption, locale)} ${b.consumptionUnit ?? ''}` : '—'}
                        </td>
                        <td className="num">{b.averageUnitPrice ? formatMoney(b.averageUnitPrice, b.currency, locale) : '—'}</td>
                        <td aria-hidden="true">
                          <div style={{ background: 'var(--color-surface-sunken)', borderRadius: 4, height: 8 }}>
                            <div
                              style={{
                                // eslint-disable-next-line no-restricted-syntax -- largura da barra (CSS), não é montante
                                width: `${maxTotal > 0 ? (Number(b.totalAmount) / maxTotal) * 100 : 0}%`,
                                background: 'var(--color-accent)',
                                borderRadius: 4,
                                height: 8,
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {list.isFetchNextPageError ? (
                <Alert>
                  {t('bills.moreError')}{' '}
                  <Button variant="secondary" className="small" onClick={() => void list.fetchNextPage()}>
                    {t('bills.retry')}
                  </Button>
                </Alert>
              ) : (
                list.hasNextPage && (
                  <Button variant="secondary" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                    {list.isFetchingNextPage ? t('bills.loadingMore') : t('bills.showMore')}
                  </Button>
                )
              )}
            </>
          )}

          {editId && <ErrorAlert error={edited.error} />}
          {editId && edited.data?.id === editId && (
            <BillForm
              key={editId}
              provider={provider}
              defaultCurrency={edited.data.currency}
              bill={edited.data}
              onDone={() => setEditId('')}
            />
          )}
          {voidId && <VoidBillForm key={voidId} billId={voidId} onDone={() => setVoidId('')} />}

          {/* The payments panel already shows the settlement of its bill: do not show it twice. */}
          {settlementId && settlementId !== openBill?.id && (
            <BillSettlement key={settlementId} billId={settlementId} locale={locale} writable={canWrite(me)} />
          )}
          {openBill && (
            <BillPayments key={openBill.id} billId={openBill.id} currency={openBill.currency} locale={locale} writable={canWrite(me)} />
          )}

          <ConsumptionPanel providerId={provider.id} locale={locale} baseCurrency={me.household.baseCurrency} />

          <h2 style={{ marginTop: 'var(--space-6)' }}>{t('compare.title')}</h2>
          <div className="card stack">
            <div className="form-row">
              <div className="field">
                <label htmlFor="cmp-a">{t('compare.bill')}</label>
                <select id="cmp-a" value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                  <option value="">{t('compare.choose')}</option>
                  {newestFirst.map((b) => (
                    <option key={b.id} value={b.id}>
                      {formatDate(b.periodStart, locale)} → {formatDate(b.periodEnd, locale)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cmp-b">{t('compare.compareWith')}</label>
                <select id="cmp-b" value={againstId} onChange={(e) => setAgainstId(e.target.value)}>
                  <option value="">{t('compare.previousBill')}</option>
                  {newestFirst
                    .filter((b) => b.id !== compareId)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {formatDate(b.periodStart, locale)} → {formatDate(b.periodEnd, locale)}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <ErrorAlert error={variance.error} />
            {variance.data && <VarianceView baseCurrency={me.household.baseCurrency} v={variance.data} locale={locale} />}
          </div>
        </>
      )}
    </>
  );
}
