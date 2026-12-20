import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type BillHistoryItem, type BillVariance, type Me, type Provider } from '../lib/api';
import { formatDate, formatMoney, todayIso } from '../lib/format';
import { amountRule, quantityRule, toApiDecimal } from '../lib/amount';
import type { ContractItem } from '../lib/contracts';
import { BillPayments } from './ContractsPage';
import { BillSettlement } from './BillSettlement';
import { ConsumptionPanel } from './ConsumptionPanel';
import { DecimalInput, ErrorAlert, QueryState, UnsavedChangesGuard, useIsDirty } from '../ui';
import { canWrite } from '../lib/permissions';

const SERVICE_TYPES: Record<string, string> = {
  electricity: 'Eletricidade',
  water: 'Água',
  gas: 'Gás',
  telecom: 'Telecomunicações',
  insurance: 'Seguros',
  school: 'Escola',
  other: 'Outro',
};
const serviceLabel = (t: string | null) => (t ? (SERVICE_TYPES[t.toLowerCase()] ?? t) : '—');

/** Faturas por página na lista do fornecedor (DE-12). */
const BILL_PAGE = 20;

/** Linhas com valor preenchido. Só se convertem ao enviar, como os outros montantes. */
function billLines(amounts: Record<keyof typeof BILL_LINE_LABELS, string>, currency: string) {
  const lines = (Object.keys(BILL_LINE_LABELS) as Array<keyof typeof BILL_LINE_LABELS>)
    .filter((type) => amounts[type].trim() !== '')
    .map((type) => ({
      description: BILL_LINE_LABELS[type],
      lineType: type,
      amount: toApiDecimal(amounts[type], amountRule(currency, true)),
    }));
  return lines.length > 0 ? lines : undefined;
}

/** Tipos de linha que o formulário de fatura preenche (a API aceita os mesmos). */
const BILL_LINE_LABELS = {
  ENERGY: 'Consumo',
  TAX: 'Impostos',
  FIXED_FEE: 'Taxa fixa',
  OTHER: 'Outros encargos',
} as const;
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
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [providerId, setProviderId] = useState('');
  const [showProvider, setShowProvider] = useState(false);

  const providerList = useQuery<Provider[]>({
    queryKey: ['providers'],
    queryFn: () => api.get<Provider[]>('/providers'),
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
        <h1>Contas de serviços</h1>
        {canWrite(me) && (
          <button onClick={() => setShowProvider(!showProvider)}>{showProvider ? 'Cancelar' : 'Novo fornecedor'}</button>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Registe as faturas de eletricidade, água, gás, internet… com o consumo. O histórico mostra o preço médio por unidade e a
        comparação separa quanto da variação veio do consumo e quanto do preço, quando as faturas têm linhas detalhadas.
      </p>

      {canWrite(me) && showProvider && (
        <ProviderForm
          onDone={(id) => {
            setShowProvider(false);
            setProviderId(id);
            void queryClient.invalidateQueries({ queryKey: ['providers'] });
          }}
        />
      )}

      {list.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há fornecedores.</p>
          <p className="small">Crie o primeiro (ex.: o fornecedor de eletricidade) para registar as suas faturas.</p>
        </div>
      ) : (
        <>
          <div className="card row" style={{ marginBottom: 'var(--space-4)' }}>
            <label htmlFor="provider" className="small">
              Fornecedor
            </label>
            <select id="provider" value={providerId} onChange={(e) => setProviderId(e.target.value)}>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {serviceLabel(p.serviceType)}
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

function ProviderForm({ onDone }: { onDone: (id: string) => void }) {
  const [name, setName] = useState('');
  const [serviceType, setServiceType] = useState('electricity');
  const [country, setCountry] = useState('PT');
  const create = useMutation({
    mutationFn: () => api.post<Provider>('/providers', { name, serviceType, country: country || undefined }),
    onSuccess: (p) => onDone(p.id),
  });
  const error = create.error instanceof ApiError ? create.error.problem : null;
  const dirty = useIsDirty([name, serviceType, country]);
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
      <h2 style={{ margin: 0 }}>Novo fornecedor</h2>
      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="pv-name">Nome</label>
          <input id="pv-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="pv-type">Tipo de serviço</label>
          <select id="pv-type" value={serviceType} onChange={(e) => setServiceType(e.target.value)}>
            {Object.entries(SERVICE_TYPES).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="pv-country">País</label>
          <input id="pv-country" value={country} maxLength={2} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
        </div>
      </div>
      <div className="row">
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? 'A criar…' : 'Criar fornecedor'}
        </button>
      </div>
    </form>
    </>
  );
}

function ProviderPanel({ provider, me, locale }: { provider: Provider; me: Me; locale: string }) {
  const queryClient = useQueryClient();
  const [showBill, setShowBill] = useState(false);
  const [compareId, setCompareId] = useState('');
  const [againstId, setAgainstId] = useState('');
  const [settlementId, setSettlementId] = useState('');
  const [openBill, setOpenBill] = useState<{ id: string; currency: string } | null>(null);

  const history = useQuery<BillHistoryItem[]>({
    queryKey: ['bill-history', provider.id],
    queryFn: () => api.get<BillHistoryItem[]>(`/bills/history/${provider.id}`),
  });
  const bills = history.data ?? [];
  const newestFirst = [...bills].reverse();

  // The navigable list: every bill of the provider, newest first, a page at a time (DE-12).
  const list = useInfiniteQuery({
    queryKey: ['bill-list', provider.id],
    queryFn: ({ pageParam }: { pageParam: string | null }) =>
      api.get<BillListPage>(`/bills/list/${provider.id}?limit=${BILL_PAGE}${pageParam ? `&cursor=${pageParam}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last: BillListPage) => last.nextCursor,
  });
  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  const variance = useQuery<BillVariance>({
    queryKey: ['bill-variance', compareId, againstId],
    queryFn: () => api.get<BillVariance>(`/bills/${compareId}/variance${againstId ? `?previousBillId=${againstId}` : ''}`),
    enabled: Boolean(compareId),
  });

  // Maior valor, só para dimensionar as barras. `Number(...)` aqui não é cálculo monetário:
  // o valor é só comparado e a largura da barra é uma percentagem aproximada. Nenhum total
  // nem saldo sai daqui; os montantes mostrados são formatados a partir da string original
  // (formatMoney). Inclui as linhas da lista, para que uma fatura antiga fora da janela não saia da barra.
  const maxTotal = Math.max(...bills.map((b) => Number(b.totalAmount)), ...rows.map((b) => Number(b.totalAmount)), 0);

  return (
    <>
      <div className="spread" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 style={{ margin: 0 }}>{provider.name}</h2>
        {canWrite(me) && (
          <button onClick={() => setShowBill(!showBill)}>{showBill ? 'Cancelar' : 'Registar fatura'}</button>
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
          <p>Ainda não há faturas deste fornecedor.</p>
        </div>
      ) : (
        <>
          {list.isPending ? (
            <p className="small muted" role="status">A carregar faturas…</p>
          ) : list.isError && !list.data ? (
            <div className="alert alert--error" role="alert">
              Não foi possível carregar as faturas.{' '}
              <button className="secondary small" onClick={() => void list.refetch()}>
                Tentar novamente
              </button>
            </div>
          ) : (
            <>
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Período</th>
                  <th className="num">Total</th>
                  <th className="num">Consumo</th>
                  <th className="num">Preço médio / unid.</th>
                  <th aria-label="Custo relativo" style={{ width: '20%' }} />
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
                      {b.totalAmount.startsWith('-') && (
                        <div>
                          <span className="badge badge--info">Crédito do fornecedor · informativo</span>
                        </div>
                      )}
                      {b.hasSettlement && (
                        <div>
                          <button
                            className="secondary"
                            aria-expanded={settlementId === b.id}
                            onClick={() => setSettlementId(settlementId === b.id ? '' : b.id)}
                            aria-label={`${Number(b.pendingSettlement) > 0 ? 'Regularização pendente' : 'Valores devolvidos'} na fatura de ${formatDate(b.periodStart, locale)}`}
                          >
                            {Number(b.pendingSettlement) > 0 ? 'Regularização pendente' : 'Valores devolvidos'}
                          </button>
                        </div>
                      )}
                      <div>
                        <button
                          className="secondary"
                          aria-expanded={openBill?.id === b.id}
                          onClick={() => setOpenBill(openBill?.id === b.id ? null : { id: b.id, currency: b.currency })}
                          aria-label={`Pagamentos da fatura de ${formatDate(b.periodStart, locale)}`}
                        >
                          Pagamentos
                        </button>
                      </div>
                    </td>
                    <td className="num">{b.consumption ? `${Number(b.consumption)} ${b.consumptionUnit ?? ''}` : '—'}</td>
                    <td className="num">{b.averageUnitPrice ? formatMoney(b.averageUnitPrice, b.currency, locale) : '—'}</td>
                    <td aria-hidden="true">
                      <div style={{ background: 'var(--color-surface-sunken)', borderRadius: 4, height: 8 }}>
                        <div
                          style={{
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
            <div className="alert alert--error" role="alert">
              Não foi possível carregar mais faturas. As linhas acima continuam válidas.{' '}
              <button className="secondary small" onClick={() => void list.fetchNextPage()}>
                Tentar novamente
              </button>
            </div>
          ) : (
            list.hasNextPage && (
              <button className="secondary" onClick={() => void list.fetchNextPage()} disabled={list.isFetchingNextPage}>
                {list.isFetchingNextPage ? 'A carregar…' : 'Mostrar mais'}
              </button>
            )
          )}
            </>
          )}

          {/* The payments panel already shows the settlement of its bill: do not show it twice. */}
          {settlementId && settlementId !== openBill?.id && (
            <BillSettlement key={settlementId} billId={settlementId} locale={locale} writable={canWrite(me)} />
          )}
          {openBill && (
            <BillPayments key={openBill.id} billId={openBill.id} currency={openBill.currency} locale={locale} writable={canWrite(me)} />
          )}

          <ConsumptionPanel providerId={provider.id} locale={locale} />

          <h2 style={{ marginTop: 'var(--space-6)' }}>Comparar períodos</h2>
          <div className="card stack">
            <div className="form-row">
              <div className="field">
                <label htmlFor="cmp-a">Fatura</label>
                <select id="cmp-a" value={compareId} onChange={(e) => setCompareId(e.target.value)}>
                  <option value="">Escolher…</option>
                  {newestFirst.map((b) => (
                    <option key={b.id} value={b.id}>
                      {formatDate(b.periodStart, locale)} → {formatDate(b.periodEnd, locale)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cmp-b">Comparar com</label>
                <select id="cmp-b" value={againstId} onChange={(e) => setAgainstId(e.target.value)}>
                  <option value="">Fatura anterior</option>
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
            {variance.isError && (
              <div className="alert alert--error" role="alert">
                {variance.error instanceof ApiError ? (variance.error.problem.detail ?? variance.error.problem.title) : 'Erro.'}
              </div>
            )}
            {variance.data && <VarianceView v={variance.data} locale={locale} />}
          </div>
        </>
      )}
    </>
  );
}

function VarianceView({ v, locale }: { v: BillVariance; locale: string }) {
  const cur = v.current?.currency ?? 'EUR';
  const unit = v.current?.consumptionUnit ?? '';
  const sign = (n: string) => (n.startsWith('-') ? 'negative' : n === '0' || /^0(\.0+)?$/.test(n) ? '' : 'positive');
  const rows: [string, string | null, boolean][] = [
    ['Por consumo (a preço constante)', v.consumptionEffect, true],
    ['Por preço unitário (a consumo constante)', v.priceEffect, true],
    ['Por impostos e taxas', v.taxEffect, true],
    ['Não atribuído', v.unexplained, true],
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
                <th>Anterior / referência</th>
                <th>Atual</th>
                <th className="num">Diferença</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Período</td>
                <td>
                  {formatDate(v.previous.periodStart, locale)} → {formatDate(v.previous.periodEnd, locale)}
                </td>
                <td>
                  {formatDate(v.current.periodStart, locale)} → {formatDate(v.current.periodEnd, locale)}
                </td>
                <td />
              </tr>
              <tr>
                <td>Custo</td>
                <td>{formatMoney(v.previous.totalAmount, cur, locale)}</td>
                <td>{formatMoney(v.current.totalAmount, cur, locale)}</td>
                <td className={`num ${sign(v.totalDelta)}`}>
                  {formatMoney(v.totalDelta, cur, locale)} ({v.totalDeltaPercent}%)
                </td>
              </tr>
              <tr>
                <td>Consumo</td>
                <td>{v.previous.consumption ? `${Number(v.previous.consumption)} ${unit}` : '—'}</td>
                <td>{v.current.consumption ? `${Number(v.current.consumption)} ${unit}` : '—'}</td>
                <td className={`num ${v.consumptionDelta ? sign(v.consumptionDelta) : ''}`}>
                  {v.consumptionDelta ? `${Number(v.consumptionDelta)} ${unit}` : '—'}
                  {v.consumptionDeltaPercent ? ` (${v.consumptionDeltaPercent}%)` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {v.previous && rows.every(([, val]) => val === null) && (
        <p className="small muted" style={{ margin: 0 }}>
          Sem decomposição
        </p>
      )}
      {rows.some(([, val]) => val !== null) && (
        <div className="table-wrap">
          <table>
            <caption className="small muted" style={{ textAlign: 'left' }}>
              De onde veio a diferença de custo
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

function BillForm({ provider, defaultCurrency, onDone }: { provider: Provider; defaultCurrency: string; onDone: () => void }) {
  const [periodStart, setStart] = useState('');
  const [periodEnd, setEnd] = useState('');
  const [issueDate, setIssue] = useState(todayIso());
  const [dueDate, setDue] = useState(todayIso());
  const [totalAmount, setTotal] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);
  const [billNumber, setNumber] = useState('');
  const [contractId, setContractId] = useState('');
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/contracts') });
  const ownContracts = (contracts.data ?? []).filter((c) => c.provider.id === provider.id);
  const [consumption, setConsumption] = useState('');
  const [unit, setUnit] = useState(provider.serviceType === 'water' ? 'm³' : provider.serviceType === 'gas' ? 'm³' : 'kWh');
  const [previousReading, setPrev] = useState('');
  const [currentReading, setCur] = useState('');
  const [readingKind, setReadingKind] = useState('');
  // Valores por tipo de linha: sem eles, a separação entre consumo, impostos e taxas não existe.
  const [lineAmounts, setLineAmounts] = useState({ ENERGY: '', TAX: '', FIXED_FEE: '', OTHER: '' });

  const create = useMutation({
    mutationFn: () =>
      api.post('/bills', {
        providerId: provider.id,
        contractId: contractId || undefined,
        billNumber: billNumber || undefined,
        periodStart,
        periodEnd,
        issueDate,
        dueDate,
        totalAmount: toApiDecimal(totalAmount, amountRule(currency, true)),
        currency,
        consumption: consumption ? toApiDecimal(consumption, quantityRule(true)) : undefined,
        consumptionUnit: consumption || previousReading || currentReading ? unit : undefined,
        previousReading: previousReading ? toApiDecimal(previousReading, quantityRule(true)) : undefined,
        currentReading: currentReading ? toApiDecimal(currentReading, quantityRule(true)) : undefined,
        readingKind: consumption && readingKind ? readingKind : undefined,
        lines: billLines(lineAmounts, currency),
      }),
    onSuccess: onDone,
  });
  const error = create.error instanceof ApiError ? create.error.problem : null;

  const dirty = useIsDirty([periodStart, periodEnd, issueDate, dueDate, totalAmount, currency, billNumber, contractId, consumption, unit, previousReading, currentReading]);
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
      <h2 style={{ margin: 0 }}>Registar fatura — {provider.name}</h2>
      <ErrorAlert error={contracts.error} />
      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="b-start">Início do período</label>
          <input id="b-start" type="date" value={periodStart} onChange={(e) => setStart(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="b-end">Fim do período</label>
          <input id="b-end" type="date" value={periodEnd} onChange={(e) => setEnd(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="b-issue">Data de emissão</label>
          <input id="b-issue" type="date" value={issueDate} onChange={(e) => setIssue(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="b-due">Vencimento</label>
          <input id="b-due" type="date" value={dueDate} onChange={(e) => setDue(e.target.value)} required />
        </div>
      </div>
      <div className="form-row">
        {(Object.keys(BILL_LINE_LABELS) as Array<keyof typeof BILL_LINE_LABELS>).map((type) => (
          <div className="field" key={type}>
            <label htmlFor={`b-line-${type}`}>{`${BILL_LINE_LABELS[type]} (${currency}, opcional)`}</label>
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
        {ownContracts.length > 0 && (
          <div className="field">
            <label htmlFor="b-contract">Contrato (opcional)</label>
            <select
              id="b-contract"
              value={contractId}
              onChange={(e) => {
                setContractId(e.target.value);
                const chosen = ownContracts.find((c) => c.id === e.target.value);
                if (chosen) setCurrency(chosen.currency);
              }}
            >
              <option value="">Sem contrato</option>
              {ownContracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.currency})
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="b-total">Total</label>
          <DecimalInput id="b-total" value={totalAmount} onChange={setTotal} rule={amountRule(currency, true)} required />
        </div>
        <div className="field">
          <label htmlFor="b-cur">Moeda</label>
          <input id="b-cur" value={currency} maxLength={3} onChange={(e) => setCurrency(e.target.value.toUpperCase())} required />
        </div>
        <div className="field">
          <label htmlFor="b-num">N.º da fatura (opcional)</label>
          <input id="b-num" value={billNumber} maxLength={60} onChange={(e) => setNumber(e.target.value)} />
        </div>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="b-cons">Consumo (opcional)</label>
          <DecimalInput id="b-cons" value={consumption} onChange={setConsumption} rule={quantityRule(true)} />
        </div>
        <div className="field">
          <label htmlFor="b-unit">Unidade</label>
          <input id="b-unit" value={unit} maxLength={20} onChange={(e) => setUnit(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="b-reading">Tipo de leitura</label>
          <select id="b-reading" value={readingKind} onChange={(e) => setReadingKind(e.target.value)}>
            <option value="">Não indicada</option>
            <option value="ACTUAL">Real</option>
            <option value="ESTIMATED">Estimada</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="b-prev">Leitura anterior</label>
          <DecimalInput id="b-prev" value={previousReading} onChange={setPrev} rule={quantityRule(true)} />
        </div>
        <div className="field">
          <label htmlFor="b-curr">Leitura atual</label>
          <DecimalInput id="b-curr" value={currentReading} onChange={setCur} rule={quantityRule(true)} />
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        Sem consumo, só é possível comparar valores totais; com consumo, a comparação separa o efeito do consumo do efeito do preço.
      </p>
      <div className="row">
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? 'A registar…' : 'Registar fatura'}
        </button>
      </div>
    </form>
    </>
  );
}
