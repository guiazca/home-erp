import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Me } from '../../../lib/api';
import type { BenefitReportData } from '../../../lib/benefits';
import { formatDate, formatMoney, currentMonth } from '../../../lib/format';
import { DataTable, QueryState, TextField } from '../../../ui';
import { queryKeys } from '../../../lib/query-keys';

/** Relatório mensal de benefícios. Todos os números vêm calculados pela API. */
export function BenefitReport({ me, personId }: { me: Me; personId: string }) {
  const { t } = useTranslation('benefits');
  const locale = me.household.locale;
  const [month, setMonth] = useState(currentMonth());
  const query = useQuery<BenefitReportData>({
    queryKey: queryKeys.benefitReport.one(month, personId),
    queryFn: () =>
      api.get<BenefitReportData>(`/finance/benefit-cards/report?month=${month}-15${personId ? `&holderPersonId=${personId}` : ''}`),
  });
  const money = (value: string, currency: string) => formatMoney(value, currency, locale);

  return (
    <section className="card" aria-labelledby="benefit-report-title">
      <h2 id="benefit-report-title">{t('report.title')}</h2>
      <div className="form-row">
        <TextField label={t('report.month')} type="month" value={month} onChange={(v) => v && setMonth(v)} />
      </div>
      <QueryState query={query}>
        {(r) => (
          <div className="stack">
            {r.cards.length === 0 && <p className="empty small">{t('report.noCards')}</p>}
            {r.cards.length > 0 && (
              <DataTable
                caption={t('report.cardsCaption')}
                rows={r.cards}
                rowKey={(c) => c.id}
                columns={[
                  { header: t('report.colCard'), cell: (c) => c.name },
                  { header: t('report.colStart'), numeric: true, cell: (c) => money(c.openingBalance, c.currency) },
                  { header: t('report.colTopUps'), numeric: true, cell: (c) => money(c.topUps, c.currency) },
                  { header: t('report.colOtherIn'), numeric: true, cell: (c) => money(c.otherIn, c.currency) },
                  { header: t('report.colPurchases'), numeric: true, cell: (c) => money(c.purchases, c.currency) },
                  { header: t('report.colReversals'), numeric: true, cell: (c) => money(c.reversals, c.currency) },
                  { header: t('report.colEnd'), numeric: true, cell: (c) => <strong>{money(c.closingBalance, c.currency)}</strong> },
                ]}
              />
            )}
            {r.spendingPower.length > 0 && (
              <div>
                <h3>{t('report.spendingPowerTitle')}</h3>
                <p className="small muted">
                  {t('report.spendingPowerNote')}
                  <strong>{t('report.notNetWorth')}</strong>
                  {t('report.spendingPowerNoteEnd')}
                  {personId ? t('report.personFilterNote') : ''}
                </p>
                <DataTable
                  caption={t('report.spendingPowerCaption')}
                  rows={r.spendingPower}
                  rowKey={(p) => p.currency}
                  columns={[
                    { header: t('report.colCurrency'), cell: (p) => p.currency },
                    { header: t('report.colMoney'), numeric: true, cell: (p) => money(p.money, p.currency) },
                    { header: t('report.colBenefits'), numeric: true, cell: (p) => money(p.benefits, p.currency) },
                    { header: t('report.colSpendingPower'), numeric: true, cell: (p) => money(p.total, p.currency) },
                  ]}
                />
              </div>
            )}
            {r.topUps.length > 0 && (
              <div>
                <h3>{t('report.topUpsTitle')}</h3>
                <DataTable
                  caption={t('report.topUpsCaption')}
                  rows={r.topUps}
                  rowKey={(x) => x.transactionId}
                  columns={[
                    { header: t('report.colDate'), cell: (x) => formatDate(x.date, locale) },
                    { header: t('report.colCard'), cell: (x) => x.cardName },
                    { header: t('report.colDescription'), cell: (x) => x.description },
                    { header: t('report.colValue'), numeric: true, cell: (x) => money(x.amount, x.currency) },
                  ]}
                />
              </div>
            )}
            {r.byCategory.length > 0 && (
              <div>
                <h3>{t('report.byCategoryTitle')}</h3>
                <DataTable
                  caption={t('report.byCategoryCaption')}
                  rows={r.byCategory}
                  rowKey={(c) => `${c.categoryId}-${c.currency}`}
                  columns={[
                    { header: t('report.colCategory'), cell: (c) => c.name },
                    { header: t('report.colValue'), numeric: true, cell: (c) => money(c.amount, c.currency) },
                  ]}
                />
              </div>
            )}
          </div>
        )}
      </QueryState>
    </section>
  );
}
