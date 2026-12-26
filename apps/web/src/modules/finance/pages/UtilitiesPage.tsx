import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type BillDetail, type BillHistoryItem, type BillVariance, type Me, type Provider } from '../../../lib/api';
import { formatDate, formatMoney, formatPercent, formatQuantity, signOf, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, quantityRule, toApiDecimal, toFieldText } from '../../../lib/amount';
import type { ContractItem } from '../../../lib/contracts';
import { BillPayments } from './ContractChecks';
import { BillSettlement } from './BillSettlement';
import { ConsumptionPanel } from './ConsumptionPanel';
import { Alert, Button, DecimalInput, ErrorAlert, QueryState, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { canWrite } from '../../../lib/permissions';

/** Tipos de serviço que a API aceita. Os rótulos vêm do catálogo `utilities`. */
const SERVICE_TYPE_KEYS = ['electricity', 'water', 'gas', 'telecom', 'insurance', 'school', 'other'] as const;

/** Faturas por página na lista do fornecedor (DE-12). */
const BILL_PAGE = 20;

/**
 * Descrição guardada em cada linha de fatura. Dados, não texto de interface:
 * não se traduzem sem uma decisão sobre os dados já gravados.
 */
const BILL_LINE_DESCRIPTIONS = {
  ENERGY: 'Consumo',
  TAX: 'Impostos',
  FIXED_FEE: 'Taxa fixa',
  OTHER: 'Outros encargos',
} as const;
type BillLineType = keyof typeof BILL_LINE_DESCRIPTIONS;

/** Linhas com valor preenchido. Só se convertem ao enviar, como os outros montantes. */
function billLines(amounts: Record<BillLineType, string>, currency: string) {
  const lines = (Object.keys(BILL_LINE_DESCRIPTIONS) as BillLineType[])
    .filter((type) => amounts[type].trim() !== '')
    .map((type) => ({
      description: BILL_LINE_DESCRIPTIONS[type],
      lineType: type,
      amount: toApiDecimal(amounts[type], amountRule(currency, true)),
    }));
  return lines.length > 0 ? lines : undefined;
}

interface BillListPage {
  items: BillHistoryItem[];
  nextCursor: string | null;
}

/**
 * Contas de serviços: fornecedores, faturas com consumo, histórico e
 * comparação entre períodos. A decomposição da variação (consumo vs. preço vs.
 * impostos) é calculada pela API; aqui só se mostra o resultado.
 */
export function UtilitiesPage({ me }: { me: Me }) {
  const { t } = useTranslation('utilities');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [providerId, setProviderId] = useState('');
  const [showProvider, setShowProvider] = useState(false);

  const providerList = useQuery<Provider[]>({
    queryKey: ['providers'],
    queryFn: () => api.get<Provider[]>('/finance/providers'),
  });
  const providers = providerList.data;

  useEffect(() => {
    if (!providerId && providers && providers.length > 0) setProviderId(providers[0]!.id);
  }, [providers, providerId]);

  const list = providers;
  if (!list) return <QueryState query={providerList}>{() => null}</QueryState>;
  const current = list.find((p) => p.id === providerId) ?? null;

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {canWrite(me) && (
          <Button variant={showProvider ? 'secondary' : 'primary'} onClick={() => setShowProvider(!showProvider)}>
            {showProvider ? t('cancel') : t('newProvider')}
          </Button>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('intro')}
      </p>

      {canWrite(me) && showProvider && (
        <ProviderForm
          defaultCountry={me.preferences?.country ?? ''}
          onDone={(id) => {
            setShowProvider(false);
            setProviderId(id);
            void queryClient.invalidateQueries({ queryKey: ['providers'] });
          }}
        />
      )}

      {list.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{t('empty.hint')}</p>
        </div>
      ) : (
        <>
          <div className="card row" style={{ marginBottom: 'var(--space-4)' }}>
            <label htmlFor="provider" className="small">
              {t('provider.label')}
            </label>
            <select id="provider" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {t('provider.option', { name: p.name, service: serviceLabel(p.serviceType, t) })}
                </option>
              ))}
            </select>
          </div>
          {current && <ProviderPanel key={current.id} provider={current} me={me} locale={locale} />}
        </>
      )}
    </>
  );
}

/** Rótulo do tipo de serviço; um tipo desconhecido mostra-se como veio da API. */
function serviceLabel(type: string | null, t: (key: string) => string): string {
  if (!type) return '—';
  const key = type.toLowerCase();
  return (SERVICE_TYPE_KEYS as readonly string[]).includes(key) ? t(`serviceTypes.${key}`) : type;
}

function ProviderForm({ defaultCountry, onDone }: { defaultCountry: string; onDone: (id: string) => void }) {
  const { t } = useTranslation('utilities');
  const [name, setName] = useState('');
  const [serviceType, setServiceType] = useState('electricity');
  const [country, setCountry] = useState(defaultCountry);
  const create = useMutation({
    mutationFn: () => api.post<Provider>('/finance/providers', { name, serviceType, country: country || undefined }),
    onSuccess: (p) => onDone(p.id),
  });
  const dirty = useIsDirty([name, serviceType, country]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card stack"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!create.isPending) create.mutate();
        }}
      >
        <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>
          {t('providerForm.title')}
        </h2>
        <ErrorAlert error={create.error} />
        <div className="form-row">
          <div className="field">
            <label htmlFor="pv-name">{t('providerForm.name')}</label>
            <input id="pv-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="pv-type">{t('providerForm.serviceType')}</label>
            <select id="pv-type" value={serviceType} onChange={(e) => setServiceType(e.target.value)}>
              {SERVICE_TYPE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {t(`serviceTypes.${k}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pv-country">{t('providerForm.country')}</label>
            <input id="pv-country" value={country} maxLength={2} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
          </div>
        </div>
        <div className="row">
          <Button type="submit" busy={create.isPending} busyLabel={t('providerForm.creating')}>
            {t('providerForm.create')}
          </Button>
        </div>
      </form>
    </>
  );
}

function ProviderPanel({ provider, me, locale }: { provider: Provider; me: Me; locale: string }) {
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
    queryKey: ['bill', editId],
    queryFn: () => api.get<BillDetail>(`/finance/bills/${editId}`),
    enabled: editId !== '',
  });

  const history = useQuery<BillHistoryItem[]>({
    queryKey: ['bill-history', provider.id],
    queryFn: () => api.get<BillHistoryItem[]>(`/finance/bills/history/${provider.id}`),
  });
  const bills = history.data ?? [];
  const newestFirst = [...bills].reverse();

  // The navigable list: every bill of the provider, newest first, a page at a time (DE-12).
  const list = useInfiniteQuery({
    queryKey: ['bill-list', provider.id],
    queryFn: ({ pageParam }: { pageParam: string | null }) =>
      api.get<BillListPage>(
        `/finance/bills/list/${provider.id}?limit=${BILL_PAGE}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last: BillListPage) => last.nextCursor,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  const variance = useQuery<BillVariance>({
    queryKey: ['bill-variance', compareId, againstId],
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
            void queryClient.invalidateQueries({ queryKey: ['bill-history', provider.id] });
            void queryClient.invalidateQueries({ queryKey: ['bill-list', provider.id] });
            void queryClient.invalidateQueries({ queryKey: ['bill-consumption', provider.id] });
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
            {variance.data && <VarianceView v={variance.data} locale={locale} />}
          </div>
        </>
      )}
    </>
  );
}

function VarianceView({ v, locale }: { v: BillVariance; locale: string }) {
  const { t } = useTranslation('utilities');
  const cur = v.current?.currency ?? 'EUR';
  const unit = v.current?.consumptionUnit ?? '';
  const sign = (n: string) => (n.startsWith('-') ? 'negative' : n === '0' || /^0(\.0+)?$/.test(n) ? '' : 'positive');
  const rows: [string, string | null, boolean][] = [
    [t('compare.consumptionEffect'), v.consumptionEffect, true],
    [t('compare.priceEffect'), v.priceEffect, true],
    [t('compare.taxEffect'), v.taxEffect, true],
    [t('compare.unexplained'), v.unexplained, true],
  ];
  return (
    <div className="stack">
      <p style={{ margin: 0 }}>{v.narrative}</p>
      {v.previous && v.current && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th />
                <th>{t('compare.reference')}</th>
                <th>{t('compare.current')}</th>
                <th className="num">{t('compare.difference')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{t('compare.period')}</td>
                <td>
                  {formatDate(v.previous.periodStart, locale)} → {formatDate(v.previous.periodEnd, locale)}
                </td>
                <td>
                  {formatDate(v.current.periodStart, locale)} → {formatDate(v.current.periodEnd, locale)}
                </td>
                <td />
              </tr>
              <tr>
                <td>{t('compare.cost')}</td>
                <td>{formatMoney(v.previous.totalAmount, cur, locale)}</td>
                <td>{formatMoney(v.current.totalAmount, cur, locale)}</td>
                <td className={`num ${sign(v.totalDelta)}`}>
                  {formatMoney(v.totalDelta, cur, locale)} ({formatPercent(v.totalDeltaPercent, locale)})
                </td>
              </tr>
              <tr>
                <td>{t('compare.consumption')}</td>
                <td>{v.previous.consumption ? `${formatQuantity(v.previous.consumption, locale)} ${unit}` : '—'}</td>
                <td>{v.current.consumption ? `${formatQuantity(v.current.consumption, locale)} ${unit}` : '—'}</td>
                <td className={`num ${v.consumptionDelta ? sign(v.consumptionDelta) : ''}`}>
                  {v.consumptionDelta ? `${formatQuantity(v.consumptionDelta, locale)} ${unit}` : '—'}
                  {v.consumptionDeltaPercent ? ` (${formatPercent(v.consumptionDeltaPercent, locale)})` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {v.previous && rows.every(([, val]) => val === null) && (
        <p className="small muted" style={{ margin: 0 }}>
          {t('compare.noDecomposition')}
        </p>
      )}
      {rows.some(([, val]) => val !== null) && (
        <div className="table-wrap">
          <table>
            <caption className="small muted" style={{ textAlign: 'left' }}>
              {t('compare.differenceCaption')}
            </caption>
            <tbody>
              {rows
                .filter(([, val]) => val !== null)
                .map(([label, val]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td className={`num ${sign(val!)}`}>{formatMoney(val!, cur, locale)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {v.limitations.length > 0 && (
        <ul className="small muted" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
          {v.limitations.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VoidBillForm({ billId, onDone }: { billId: string; onDone: () => void }) {
  const { t } = useTranslation('utilities');
  const [reason, setReason] = useState('');
  const voidBill = useMutation({ mutationFn: () => api.post(`/finance/bills/${billId}/void`, { reason }), onSuccess: onDone });
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (!voidBill.isPending) voidBill.mutate();
      }}
    >
      <h3 style={{ margin: 0 }}>{t('voidForm.title')}</h3>
      <p className="small muted" style={{ margin: 0 }}>
        {t('voidForm.note')}
      </p>
      <ErrorAlert error={voidBill.error} />
      <div className="field">
        <label htmlFor="void-reason">{t('voidForm.reason')}</label>
        <input id="void-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} required />
      </div>
      <div className="row">
        <Button type="submit" busy={voidBill.isPending} busyLabel={t('voidForm.submitting')}>
          {t('voidForm.submit')}
        </Button>
      </div>
    </form>
  );
}

/** Registers a bill, or corrects `bill`: provider, contract and currency stay as they are. */
function BillForm({
  provider,
  defaultCurrency,
  bill,
  onDone,
}: {
  provider: Provider;
  defaultCurrency: string;
  bill?: BillDetail;
  onDone: () => void;
}) {
  const { t } = useTranslation('utilities');
  const quantity = (stored: string | null | undefined) => toFieldText(stored, 0);
  const lineText = (type: string) =>
    amountFieldText(bill?.lines.find((l) => l.lineType === type)?.amount, bill?.currency ?? defaultCurrency);
  const [periodStart, setStart] = useState(bill?.periodStart ?? '');
  const [periodEnd, setEnd] = useState(bill?.periodEnd ?? '');
  const [issueDate, setIssue] = useState(bill?.issueDate ?? todayIso());
  const [dueDate, setDue] = useState(bill?.dueDate ?? todayIso());
  const [totalAmount, setTotal] = useState(amountFieldText(bill?.totalAmount, bill?.currency ?? defaultCurrency));
  const [currency, setCurrency] = useState(defaultCurrency);
  const [billNumber, setNumber] = useState(bill?.billNumber ?? '');
  const [contractId, setContractId] = useState('');
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/finance/contracts') });
  const ownContracts = (contracts.data ?? []).filter((c) => c.provider.id === provider.id);
  const [consumption, setConsumption] = useState(quantity(bill?.consumption));
  const [unit, setUnit] = useState(
    bill?.consumptionUnit ?? (provider.serviceType === 'water' ? 'm³' : provider.serviceType === 'gas' ? 'm³' : 'kWh'),
  );
  const [previousReading, setPrev] = useState(quantity(bill?.previousReading));
  const [currentReading, setCur] = useState(quantity(bill?.currentReading));
  const [readingKind, setReadingKind] = useState<string>(bill?.readingKind ?? '');
  // Valores por tipo de linha: sem eles, a separação entre consumo, impostos e taxas não existe.
  const initialLines: Record<BillLineType, string> = {
    ENERGY: lineText('ENERGY'),
    TAX: lineText('TAX'),
    FIXED_FEE: lineText('FIXED_FEE'),
    OTHER: lineText('OTHER'),
  };
  const [lineAmounts, setLineAmounts] = useState(initialLines);
  const linesTouched = (Object.keys(initialLines) as BillLineType[]).some((type) => lineAmounts[type] !== initialLines[type]);

  const create = useMutation({
    mutationFn: (allowDuplicate: boolean | void) => {
      const fields = {
        billNumber: billNumber || undefined,
        periodStart,
        periodEnd,
        issueDate,
        dueDate,
        totalAmount: toApiDecimal(totalAmount, amountRule(currency, true)),
        consumption: consumption ? toApiDecimal(consumption, quantityRule(true)) : undefined,
        consumptionUnit: consumption || previousReading || currentReading ? unit : undefined,
        previousReading: previousReading ? toApiDecimal(previousReading, quantityRule(true)) : undefined,
        currentReading: currentReading ? toApiDecimal(currentReading, quantityRule(true)) : undefined,
        readingKind: consumption && readingKind ? readingKind : undefined,
      };
      // Untouched lines are not sent: what the API holds about each one stays.
      return bill
        ? api.patch(`/finance/bills/${bill.id}`, { ...fields, lines: linesTouched ? (billLines(lineAmounts, currency) ?? []) : undefined })
        : api.post('/finance/bills', {
            ...fields,
            providerId: provider.id,
            contractId: contractId || undefined,
            currency,
            lines: billLines(lineAmounts, currency),
            allowDuplicate: allowDuplicate || undefined,
          });
    },
    onSuccess: onDone,
  });
  const duplicate = create.error instanceof ApiError && create.error.problem.messageCode === 'BILL_POSSIBLE_DUPLICATE';

  const dirty = useIsDirty([
    periodStart,
    periodEnd,
    issueDate,
    dueDate,
    totalAmount,
    currency,
    billNumber,
    contractId,
    consumption,
    unit,
    previousReading,
    currentReading,
  ]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card stack"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!create.isPending) create.mutate(false);
        }}
      >
        <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>
          {t(bill ? 'billForm.editTitle' : 'billForm.title', { provider: provider.name })}
        </h2>
        <ErrorAlert error={contracts.error} />
        <ErrorAlert error={create.error} />
        {duplicate && (
          <div className="row">
            <Button variant="secondary" onClick={() => create.mutate(true)}>
              {t('billForm.registerAnyway')}
            </Button>
          </div>
        )}
        <div className="form-row">
          <div className="field">
            <label htmlFor="b-start">{t('billForm.periodStart')}</label>
            <input id="b-start" type="date" value={periodStart} onChange={(e) => setStart(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-end">{t('billForm.periodEnd')}</label>
            <input id="b-end" type="date" value={periodEnd} onChange={(e) => setEnd(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-issue">{t('billForm.issueDate')}</label>
            <input id="b-issue" type="date" value={issueDate} onChange={(e) => setIssue(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor="b-due">{t('billForm.dueDate')}</label>
            <input id="b-due" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} required />
          </div>
        </div>
        <div className="form-row">
          {(Object.keys(BILL_LINE_DESCRIPTIONS) as BillLineType[]).map((type) => (
            <div className="field" key={type}>
              <label htmlFor={`b-line-${type}`}>{t('billForm.lineLabel', { label: t(`lineTypes.${type}`), currency })}</label>
              <DecimalInput
                id={`b-line-${type}`}
                value={lineAmounts[type]}
                onChange={(value) => setLineAmounts((prev) => ({ ...prev, [type]: value }))}
                rule={amountRule(currency, true)}
              />
            </div>
          ))}
        </div>
        <div className="form-row">
          {!bill && ownContracts.length > 0 && (
            <div className="field">
              <label htmlFor="b-contract">{t('billForm.contract')}</label>
              <select
                id="b-contract"
                value={contractId}
                onChange={(e) => {
                  setContractId(e.target.value);
                  const chosen = ownContracts.find((c) => c.id === e.target.value);
                  if (chosen) setCurrency(chosen.currency);
                }}
              >
                <option value="">{t('billForm.noContract')}</option>
                {ownContracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.currency})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="field">
            <label htmlFor="b-total">{t('billForm.total')}</label>
            <DecimalInput id="b-total" value={totalAmount} onChange={setTotal} rule={amountRule(currency, true)} required />
          </div>
          <div className="field">
            <label htmlFor="b-cur">{t('billForm.currency')}</label>
            <input
              id="b-cur"
              value={currency}
              maxLength={3}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              disabled={Boolean(bill)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="b-num">{t('billForm.billNumber')}</label>
            <input id="b-num" value={billNumber} maxLength={60} onChange={(e) => setNumber(e.target.value)} />
          </div>
        </div>
        <div className="form-row">
          <div className="field">
            <label htmlFor="b-cons">{t('billForm.consumption')}</label>
            <DecimalInput id="b-cons" value={consumption} onChange={setConsumption} rule={quantityRule(true)} />
          </div>
          <div className="field">
            <label htmlFor="b-unit">{t('billForm.unit')}</label>
            <input id="b-unit" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="b-reading">{t('billForm.readingKind')}</label>
            <select id="b-reading" value={readingKind} onChange={(e) => setReadingKind(e.target.value)}>
              <option value="">{t('billForm.notIndicated')}</option>
              <option value="ACTUAL">{t('billForm.actual')}</option>
              <option value="ESTIMATED">{t('billForm.estimated')}</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="b-prev">{t('billForm.previousReading')}</label>
            <DecimalInput id="b-prev" value={previousReading} onChange={setPrev} rule={quantityRule(true)} />
          </div>
          <div className="field">
            <label htmlFor="b-curr">{t('billForm.currentReading')}</label>
            <DecimalInput id="b-curr" value={currentReading} onChange={setCur} rule={quantityRule(true)} />
          </div>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {t('billForm.note')}
        </p>
        <div className="row">
          <Button type="submit" busy={create.isPending} busyLabel={t(bill ? 'billForm.saving' : 'billForm.submitting')}>
            {t(bill ? 'billForm.save' : 'billForm.submit')}
          </Button>
        </div>
      </form>
    </>
  );
}
