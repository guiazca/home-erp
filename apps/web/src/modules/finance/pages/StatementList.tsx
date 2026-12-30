import { ErrorAlert, Button } from '../../../ui';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type CardSummary, type Statement } from '../../../lib/api';
import { formatDate, formatMoney, signOf, statementStatusLabel } from '../../../lib/format';
import { queryKeys } from '../../../lib/query-keys';

export function StatementList({
  card,
  locale,
  writable,
  onPay,
}: {
  card: CardSummary;
  locale: string;
  writable: boolean;
  onPay: (statementId: string) => void;
}) {
  const { t } = useTranslation('forms');
  const statementsQuery = useQuery<Statement[]>({
    queryKey: queryKeys.statements.ofCard(card.id),
    queryFn: () => api.get<Statement[]>(`/finance/cards/${card.id}/statements`),
  });
  const { data: statements, isLoading } = statementsQuery;

  if (isLoading) return <p className="small muted">{t('statements.loading')}</p>;
  if (statementsQuery.isError) return <ErrorAlert error={statementsQuery.error} />;
  if (!statements || statements.length === 0) {
    return <p className="empty small">{t('statements.empty')}</p>;
  }

  return (
    <div className="cartao-faturas-wrap">
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t('statements.columns.closing')}</th>
              <th>{t('statements.columns.dueDate')}</th>
              <th className="num">{t('statements.columns.total')}</th>
              <th className="num">{t('statements.columns.paid')}</th>
              <th className="num">{t('statements.columns.outstanding')}</th>
              <th>{t('statements.columns.status')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {statements.map((s) => {
              const outstanding = signOf(s.outstanding);
              return (
                <tr key={s.id}>
                  <td className="muted">{formatDate(s.closingDate, locale)}</td>
                  <td className="muted">{formatDate(s.dueDate, locale)}</td>
                  <td className="num">
                    {formatMoney(s.totalAmount, s.currency, locale)}
                    {signOf(s.creditApplied) > 0 && (
                      <div className="small muted">
                        {t('statements.creditApplied', { amount: formatMoney(s.creditApplied, s.currency, locale) })}
                      </div>
                    )}
                    {signOf(s.creditCarriedForward) > 0 && (
                      <div className="small positive">
                        {t('statements.creditCarried', { amount: formatMoney(s.creditCarriedForward, s.currency, locale) })}
                      </div>
                    )}
                  </td>
                  <td className="num">{formatMoney(s.paidAmount, s.currency, locale)}</td>
                  <td className="num">{formatMoney(s.outstanding, s.currency, locale)}</td>
                  <td>
                    <span
                      className={`badge ${
                        s.status === 'PAID'
                          ? 'badge--positive'
                          : s.status === 'PARTIALLY_PAID'
                            ? 'badge--warning'
                            : s.status === 'OVERDUE'
                              ? 'badge--negative'
                              : 'badge--neutral'
                      }`}
                    >
                      {statementStatusLabel(s.status)}
                    </span>
                  </td>
                  <td>
                    {writable && outstanding > 0 && (
                      <Button variant="secondary" className="cartao-faturas-pagar" onClick={() => onPay(s.id)}>
                        {t('statements.pay')}
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
