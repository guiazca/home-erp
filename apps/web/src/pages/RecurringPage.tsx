import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type Category, type Me, type RecurringFrequency, type RecurringRule } from '../lib/api';
import { formatDate, formatMoney, todayIso } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal, toFieldText } from '../lib/amount';
import type { ContractItem } from '../lib/contracts';
import { canWrite } from '../lib/permissions';
import { PersonSelect } from '../lib/people';
import { DecimalInput, ErrorAlert, QueryState, SelectField, UnsavedChangesGuard, useIsDirty } from '../ui';
import { DiscardCharge } from './DiscardCharge';

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  WEEKLY: 'Semanal',
  BIWEEKLY: 'Quinzenal',
  MONTHLY: 'Mensal',
  BIMONTHLY: 'Bimestral',
  QUARTERLY: 'Trimestral',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};

const CHARGE_STATUS: Record<string, { label: string; badge: string }> = {
  EXPECTED: { label: 'Esperada', badge: 'badge--info' },
  MISSING: { label: 'Em falta', badge: 'badge--negative' },
  MATCHED: { label: 'Encontrada', badge: 'badge--positive' },
  DISMISSED: { label: 'Descartada', badge: 'badge--neutral' },
};

/**
 * Recorrências: o que costuma ser cobrado e quando. As datas esperadas são
 * calculadas e geradas pela API (idempotentes por regra e data); este ecrã
 * limita-se a pedir a criação, a edição e a pausa.
 */
export function RecurringPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<RecurringRule | 'new' | null>(null);

  const recurring = useQuery<RecurringRule[]>({
    queryKey: ['recurring'],
    queryFn: () => api.get<RecurringRule[]>('/recurring'),
  });
  const { data: accounts, error: accountsError } = useQuery<Account[]>({ queryKey: ['accounts'], queryFn: () => api.get<Account[]>('/accounts'), select: (list) => list.filter((a) => a.status === 'ACTIVE'), });
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: ['categories-flat'],
    queryFn: () => api.get<Category[]>('/categories/flat'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['recurring'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    void queryClient.invalidateQueries({ queryKey: ['inbox-counts'] });
  };
  const toggle = useMutation({
    mutationFn: (r: RecurringRule) => api.patch(`/recurring/${r.id}`, { isActive: !r.isActive }),
    onSuccess: refresh,
  });
  const toggleError = toggle.error instanceof ApiError ? toggle.error.problem : null;

  const list = recurring.data;
  if (!list) return <QueryState query={recurring}>{() => null}</QueryState>;

  // Resumo: cada regra traz só as suas próximas cobranças (ver RecurringService.list).
  const allUpcoming = list
    .filter((r) => r.isActive)
    .flatMap((r) => r.nextCharges.filter((c) => c.status !== 'MATCHED' && c.status !== 'DISMISSED').map((c) => ({ rule: r, charge: c })))
    .sort((a, b) => a.charge.dueDate.localeCompare(b.charge.dueDate));
  const upcoming = allUpcoming.slice(0, 10);

  return (
    <>
      <div className="page-header">
        <h1>Recorrências</h1>
        {writable && (
          <button onClick={() => setEditing(editing ? null : 'new')}>{editing ? 'Cancelar' : 'Nova recorrência'}</button>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        O que costuma ser cobrado todos os meses, anos… O sistema gera as próximas cobranças esperadas e avisa quando uma não
        chega ou vem com um valor muito diferente. Pausar uma recorrência suspende os avisos sem apagar o histórico.
      </p>

      <ErrorAlert error={accountsError ?? categoriesError} />
      {toggleError && (
        <div className="alert alert--error" role="alert">
          {toggleError.detail ?? toggleError.title}
        </div>
      )}

      {editing && writable && (
        <RuleForm
          key={editing === 'new' ? 'new' : editing.id}
          rule={editing === 'new' ? null : editing}
          me={me}
          accounts={(accounts ?? []).filter((a) => a.kind === 'ASSET')}
          categories={(categories ?? []).filter((c) => c.type === 'EXPENSE')}
          onDone={() => {
            setEditing(null);
            refresh();
          }}
        />
      )}

      <h2>Próximos vencimentos</h2>
      {upcoming.length === 0 ? (
        <div className="card empty">
          <p>Sem vencimentos previstos.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Recorrência</th>
                <th className="num">Valor esperado</th>
                <th>Estado</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {upcoming.map(({ rule, charge }) => (
                <tr key={charge.id}>
                  <td>{formatDate(charge.dueDate, locale)}</td>
                  <td>{rule.name}</td>
                  <td className="num">{charge.expectedAmount ? formatMoney(charge.expectedAmount, rule.currency, locale) : 'Variável'}</td>
                  <td>
                    <span className={`badge ${CHARGE_STATUS[charge.status]?.badge ?? 'badge--neutral'}`}>
                      {CHARGE_STATUS[charge.status]?.label ?? charge.status}
                    </span>
                  </td>
                  <td>
                    {canWrite(me) && (
                      <DiscardCharge chargeId={charge.id} label={`${rule.name} de ${formatDate(charge.dueDate, locale)}`} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {allUpcoming.length > upcoming.length && (
            <p className="small muted">Mostram-se só os {upcoming.length} vencimentos mais próximos.</p>
          )}
        </div>
      )}

      <h2 style={{ marginTop: 'var(--space-6)' }}>Todas as recorrências</h2>
      {list.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há recorrências.</p>
          <p className="small">Ex.: renda, ginásio, seguros, subscrições, contas de serviços.</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Frequência</th>
                <th className="num">Valor esperado</th>
                <th>Próxima</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const next = r.nextCharges.find((c) => c.status === 'EXPECTED' || c.status === 'MISSING');
                return (
                  <tr key={r.id} style={r.isActive ? undefined : { opacity: 0.65 }}>
                    <td>
                      {r.name}
                      <div className="small muted">
                        {[r.category, r.account].filter(Boolean).join(' · ') || '—'}
                      </div>
                      {r.dismissedCount > 0 && <DismissedCharges ruleId={r.id} count={r.dismissedCount} locale={locale} />}
                    </td>
                    <td>
                      {FREQUENCY_LABELS[r.frequency]}
                      {r.dayOfMonth && r.frequency !== 'WEEKLY' && r.frequency !== 'BIWEEKLY' ? ` · dia ${r.dayOfMonth}` : ''}
                    </td>
                    <td className="num">{r.expectedAmount ? formatMoney(r.expectedAmount, r.currency, locale) : 'Variável'}</td>
                    <td>{r.isActive && next ? formatDate(next.dueDate, locale) : '—'}</td>
                    <td>
                      <span className={`badge ${r.isActive ? 'badge--positive' : 'badge--neutral'}`}>{r.isActive ? 'Ativa' : 'Pausada'}</span>
                    </td>
                    <td>
                      {writable && (
                        <div className="row">
                          <button className="secondary" onClick={() => setEditing(r)}>
                            Editar
                          </button>
                          <button className="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(r)}>
                            {r.isActive ? 'Pausar' : 'Reativar'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Descartadas de uma regra, por páginas. Só pede a primeira página quando a secção abre. */
function DismissedCharges({ ruleId, count, locale }: { ruleId: string; count: number; locale: string }) {
  const [open, setOpen] = useState(false);
  const charges = useInfiniteQuery({
    queryKey: ['recurring', ruleId, 'dismissed-charges'],
    enabled: open,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '50' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<{ items: Array<{ id: string; dueDate: string; reason: string | null }>; nextCursor: string | null }>(
        `/recurring/${ruleId}/dismissed-charges?${query}`,
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = charges.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <details className="small muted" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Cobranças descartadas ({count})</summary>
      {rows.length > 0 && (
        <ul>
          {rows.map((c) => (
            <li key={c.id}>
              {formatDate(c.dueDate, locale)}: {c.reason}
            </li>
          ))}
        </ul>
      )}
      <ErrorAlert error={charges.error} />
      {charges.hasNextPage && (
        <button type="button" className="secondary small" disabled={charges.isFetchingNextPage} onClick={() => void charges.fetchNextPage()}>
          Carregar mais
        </button>
      )}
    </details>
  );
}

/** Tolerated change, in percent: two decimals, as the API takes it. */
const PERCENT = { maxDecimals: 2, unit: '%' } as const;

function RuleForm({
  rule,
  me,
  accounts,
  categories,
  onDone,
}: {
  rule: RecurringRule | null;
  me: Me;
  accounts: Account[];
  categories: Category[];
  onDone: () => void;
}) {
  const [name, setName] = useState(rule?.name ?? '');
  const [variable, setVariable] = useState(rule ? rule.expectedAmount === null : false);
  const [storedAmount] = useState(() => (rule ? amountFieldText(rule.expectedAmount, rule.currency) : ''));
  const [amount, setAmount] = useState(storedAmount);
  const [frequency, setFrequency] = useState<RecurringFrequency>(rule?.frequency ?? 'MONTHLY');
  const [day, setDay] = useState(String(rule?.dayOfMonth ?? Number(todayIso().slice(8))));
  const [startDate, setStart] = useState(rule?.startDate ?? todayIso());
  const [categoryId, setCategory] = useState(rule?.categoryId ?? '');
  const [accountId, setAccount] = useState(rule?.accountId ?? '');
  const [contractId, setContract] = useState(rule?.contractId ?? '');
  const [responsiblePersonId, setResponsible] = useState(rule?.responsiblePersonId ?? '');
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/contracts') });
  const [tolerance, setTolerance] = useState(String(rule?.toleranceDays ?? 5));
  const [storedVariance] = useState(() => toFieldText(rule?.variancePercent ?? '10', 0));
  const [variance, setVariance] = useState(storedVariance);

  const accountCurrency = accounts.find((a) => a.id === accountId)?.currency;
  const currency = rule?.currency ?? accountCurrency ?? me.household.baseCurrency;
  const weekly = frequency === 'WEEKLY' || frequency === 'BIWEEKLY';

  const save = useMutation({
    mutationFn: () => {
      const common = {
        name,
        frequency,
        dayOfMonth: weekly ? undefined : Number(day),
        toleranceDays: Number(tolerance),
        variancePercent: toApiDecimal(variance, PERCENT, storedVariance),
      };
      if (rule) {
        return api.patch(`/recurring/${rule.id}`, {
          ...common,
          expectedAmount: variable || !amount ? null : toApiDecimal(amount, amountRule(currency), storedAmount),
          categoryId: categoryId || null,
          accountId: accountId || null,
          contractId: contractId || null,
          responsiblePersonId: responsiblePersonId || null,
        });
      }
      return api.post('/recurring', {
        ...common,
        currency,
        startDate,
        isVariable: variable || !amount,
        expectedAmount: variable || !amount ? undefined : toApiDecimal(amount, amountRule(currency)),
        categoryId: categoryId || undefined,
        accountId: accountId || undefined,
        contractId: contractId || undefined,
        responsiblePersonId: responsiblePersonId || undefined,
      });
    },
    onSuccess: onDone,
  });
  const error = save.error instanceof ApiError ? save.error.problem : null;

  const dirty = useIsDirty([name, variable, amount, frequency, day, startDate, categoryId, accountId, contractId, responsiblePersonId, tolerance, variance]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card stack"
      style={{ marginBottom: 'var(--space-4)' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 style={{ margin: 0 }}>{rule ? `Editar «${rule.name}»` : 'Nova recorrência'}</h2>
      {error && (
        <div className="alert alert--error" role="alert">
          {error.detail ?? error.title}
        </div>
      )}
      <ErrorAlert error={contracts.error} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="rc-name">Nome</label>
          <input id="rc-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="rc-freq">Frequência</label>
          <select id="rc-freq" value={frequency} onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}>
            {(Object.keys(FREQUENCY_LABELS) as RecurringFrequency[]).map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABELS[f]}
              </option>
            ))}
          </select>
        </div>
        {!weekly && (
          <div className="field">
            <label htmlFor="rc-day">Dia do mês</label>
            <input id="rc-day" type="number" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} required />
          </div>
        )}
        {!rule && (
          <div className="field">
            <label htmlFor="rc-start">Primeira data</label>
            <input id="rc-start" type="date" value={startDate} onChange={(e) => setStart(e.target.value)} required />
          </div>
        )}
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="rc-amount">Valor esperado ({currency})</label>
          <DecimalInput
            id="rc-amount"
            value={amount}
            placeholder={variable ? 'Variável' : '0,00'}
            disabled={variable}
            onChange={setAmount}
            rule={amountRule(currency)}
            prefilled={storedAmount}
          />
          <div className="row small" style={{ gap: 'var(--space-2)', alignItems: 'center' }}>
            <input
              id="rc-variable"
              type="checkbox"
              checked={variable}
              onChange={(e) => setVariable(e.target.checked)}
              style={{ width: 'auto', margin: 0 }}
            />
            <label htmlFor="rc-variable">Valor variável (ex.: eletricidade)</label>
          </div>
        </div>
        <div className="field">
          <label htmlFor="rc-cat">Categoria</label>
          <select id="rc-cat" value={categoryId} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Sem categoria</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.path}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rc-acc">Conta</label>
          <select id="rc-acc" value={accountId} onChange={(e) => setAccount(e.target.value)}>
            <option value="">Qualquer</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-row">
        <SelectField
          label="Contrato"
          value={contractId}
          onChange={setContract}
          hint={`Só aparecem contratos em ${currency}.`}
        >
          <option value="">Sem contrato</option>
          {(contracts.data ?? [])
            .filter((c) => c.currency === currency && (c.isActive || c.id === contractId))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.provider.name}
              </option>
            ))}
        </SelectField>
        <PersonSelect label="Responsável" value={responsiblePersonId} onChange={setResponsible} emptyLabel="Despesa partilhada" />
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="rc-tol">Tolerância (dias) antes de avisar que não chegou</label>
          <input id="rc-tol" type="number" min={0} max={60} value={tolerance} onChange={(e) => setTolerance(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="rc-var">Avisar se o valor variar mais de (%)</label>
          <DecimalInput id="rc-var" value={variance} onChange={setVariance} rule={PERCENT} prefilled={storedVariance} required />
        </div>
      </div>
      {rule && (
        <p className="small muted" style={{ margin: 0 }}>
          Mudar a frequência, o dia ou o valor regenera as próximas cobranças esperadas; as já encontradas ou assinaladas como em
          falta não são alteradas.
        </p>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'A guardar…' : rule ? 'Guardar alterações' : 'Criar recorrência'}
        </button>
      </div>
    </form>
    </>
  );
}
