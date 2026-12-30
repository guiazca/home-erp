import { useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Account, type Category, type Me, type RecurringFrequency, type RecurringRule } from '../../../lib/api';
import { formatDate, formatMoney, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, readField, toApiDecimal, toFieldText } from '../../../lib/amount';
import type { ContractItem } from '../../../lib/contracts';
import { PersonSelect } from '../../../lib/people';
import { Badge, Button, DecimalInput, ErrorAlert, QueryState, SelectField, TextField, useFocusOnOpen } from '../../../ui';
import { DiscardCharge } from './DiscardCharge';
import { canWrite } from '../../../lib/permissions';
import { queryKeys } from '../../../lib/query-keys';

const FREQUENCIES: RecurringFrequency[] = ['WEEKLY', 'BIWEEKLY', 'MONTHLY', 'BIMONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL'];

const CHARGE_STATUS: Record<
  string,
  { key: 'expected' | 'overdue' | 'missing' | 'matched' | 'dismissed'; tone: 'info' | 'negative' | 'positive' | 'neutral' }
> = {
  EXPECTED: { key: 'expected', tone: 'info' },
  MISSING: { key: 'missing', tone: 'negative' },
  MATCHED: { key: 'matched', tone: 'positive' },
  DISMISSED: { key: 'dismissed', tone: 'neutral' },
};

/** An expected charge the server says is past due reads as the calendar does. */
const chargeStatus = (charge: { status: string; overdue?: boolean }) =>
  charge.status === 'EXPECTED' && charge.overdue ? ({ key: 'overdue', tone: 'negative' } as const) : CHARGE_STATUS[charge.status];

/**
 * Recorrências: o que costuma ser cobrado e quando. As datas esperadas são
 * calculadas e geradas pela API (idempotentes por regra e data); este ecrã
 * limita-se a pedir a criação, a edição e a pausa.
 */
export function RecurringPage({ me }: { me: Me }) {
  const writable = canWrite(me);
  const { t } = useTranslation('recurring');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<RecurringRule | 'new' | null>(null);

  const recurring = useQuery<RecurringRule[]>({
    queryKey: queryKeys.recurring.all,
    queryFn: () => api.get<RecurringRule[]>('/finance/recurring'),
  });
  const { data: accounts, error: accountsError } = useQuery<Account[]>({
    queryKey: queryKeys.accounts.all,
    queryFn: () => api.get<Account[]>('/finance/accounts'),
    select: (list) => list.filter((a) => a.status === 'ACTIVE'),
  });
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.recurring.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.inboxCounts.all });
    // Committed charges (rules, dismissals) are what the budget reserves.
    void queryClient.invalidateQueries({ queryKey: queryKeys.budget.all });
  };
  const toggle = useMutation({
    mutationFn: (r: RecurringRule) => api.patch(`/finance/recurring/${r.id}`, { isActive: !r.isActive }),
    onSuccess: refresh,
  });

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
        <h1>{t('title')}</h1>
        {writable && (
          <Button variant={editing ? 'secondary' : 'primary'} onClick={() => setEditing(editing ? null : 'new')}>
            {editing ? t('cancel') : t('newRule')}
          </Button>
        )}
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        {t('intro')}
      </p>

      <ErrorAlert error={accountsError ?? categoriesError} />
      <ErrorAlert error={toggle.error} />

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

      <h2>{t('upcoming.title')}</h2>
      {upcoming.length === 0 ? (
        <div className="card empty">
          <p>{t('upcoming.empty')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('upcoming.date')}</th>
                <th>{t('upcoming.rule')}</th>
                <th className="num">{t('upcoming.expected')}</th>
                <th>{t('upcoming.status')}</th>
                <th aria-label={t('upcoming.actions')} />
              </tr>
            </thead>
            <tbody>
              {upcoming.map(({ rule, charge }) => (
                <tr key={charge.id}>
                  <td>{formatDate(charge.dueDate, locale)}</td>
                  <td>{rule.name}</td>
                  <td className="num">
                    {charge.expectedAmount ? formatMoney(charge.expectedAmount, rule.currency, locale) : t('upcoming.variable')}
                  </td>
                  <td>
                    {chargeStatus(charge) ? (
                      <Badge tone={chargeStatus(charge)?.tone}>{t(`charge.${chargeStatus(charge)!.key}`)}</Badge>
                    ) : (
                      <Badge>{charge.status}</Badge>
                    )}
                  </td>
                  <td>
                    {canWrite(me) && (
                      <DiscardCharge
                        chargeId={charge.id}
                        label={t('upcoming.chargeLabel', { name: rule.name, date: formatDate(charge.dueDate, locale) })}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {allUpcoming.length > upcoming.length && <p className="small muted">{t('upcoming.limited', { count: upcoming.length })}</p>}
        </div>
      )}

      <h2 style={{ marginTop: 'var(--space-6)' }}>{t('all.title')}</h2>
      {list.length === 0 ? (
        <div className="card empty">
          <p>{t('all.empty')}</p>
          <p className="small">{t('all.examples')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('all.name')}</th>
                <th>{t('all.frequency')}</th>
                <th className="num">{t('all.expected')}</th>
                <th>{t('all.next')}</th>
                <th>{t('all.status')}</th>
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
                      <div className="small muted">{[r.category, r.account].filter(Boolean).join(' · ') || '—'}</div>
                      {r.dismissedCount > 0 && <DismissedCharges ruleId={r.id} count={r.dismissedCount} locale={locale} />}
                    </td>
                    <td>
                      {t(`frequency.${r.frequency}`)}
                      {r.dayOfMonth && r.frequency !== 'WEEKLY' && r.frequency !== 'BIWEEKLY'
                        ? ` · ${t('all.dayOfMonth', { day: r.dayOfMonth })}`
                        : ''}
                    </td>
                    <td className="num">{r.expectedAmount ? formatMoney(r.expectedAmount, r.currency, locale) : t('upcoming.variable')}</td>
                    <td>{r.isActive && next ? formatDate(next.dueDate, locale) : '—'}</td>
                    <td>
                      <Badge tone={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? t('all.active') : t('all.paused')}</Badge>
                      {r.endDate && <div className="small muted">{t('all.endsOn', { date: formatDate(r.endDate, locale) })}</div>}
                    </td>
                    <td>
                      {writable && (
                        <div className="row">
                          <Button variant="secondary" onClick={() => setEditing(r)}>
                            {t('all.edit')}
                          </Button>
                          <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(r)}>
                            {r.isActive ? t('all.pause') : t('all.resume')}
                          </Button>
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
  const { t } = useTranslation('recurring');
  const [open, setOpen] = useState(false);
  const charges = useInfiniteQuery({
    queryKey: queryKeys.recurring.dismissedCharges(ruleId),
    enabled: open,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: '50' });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<{ items: Array<{ id: string; dueDate: string; reason: string | null }>; nextCursor: string | null }>(
        `/finance/recurring/${ruleId}/dismissed-charges?${query}`,
      );
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const rows = charges.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <details className="small muted" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{t('dismissed.summary', { count })}</summary>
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
        <Button variant="secondary" className="small" disabled={charges.isFetchingNextPage} onClick={() => void charges.fetchNextPage()}>
          {t('dismissed.loadMore')}
        </Button>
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
  const { t } = useTranslation('recurring');
  const [name, setName] = useState(rule?.name ?? '');
  const [variable, setVariable] = useState(rule ? rule.expectedAmount === null : false);
  const [storedAmount] = useState(() => (rule ? amountFieldText(rule.expectedAmount, rule.currency) : ''));
  const [amount, setAmount] = useState(storedAmount);
  const [frequency, setFrequency] = useState<RecurringFrequency>(rule?.frequency ?? 'MONTHLY');
  // eslint-disable-next-line no-restricted-syntax -- dia do mês, não é montante
  const [day, setDay] = useState(String(rule?.dayOfMonth ?? Number(todayIso().slice(8))));
  const [startDate, setStart] = useState(rule?.startDate ?? todayIso());
  const [endDate, setEnd] = useState(rule?.endDate ?? '');
  // Paid at the start of the cycle (stops on the date) or at its end (the last charge is partial).
  const [billingTiming, setBilling] = useState<'ADVANCE' | 'ARREARS'>(rule?.billingTiming ?? 'ADVANCE');
  const [estimate, setEstimate] = useState('');
  // Once the owner corrects the pre-filled amount, the API's estimate stops overwriting it.
  const [estimateEdited, setEstimateEdited] = useState(false);
  const [categoryId, setCategory] = useState(rule?.categoryId ?? '');
  const [accountId, setAccount] = useState(rule?.accountId ?? '');
  const [contractId, setContract] = useState(rule?.contractId ?? '');
  const [responsiblePersonId, setResponsible] = useState(rule?.responsiblePersonId ?? '');
  const contracts = useQuery<ContractItem[]>({
    queryKey: queryKeys.contracts.all,
    queryFn: () => api.get<ContractItem[]>('/finance/contracts'),
  });
  const [tolerance, setTolerance] = useState(String(rule?.toleranceDays ?? 5));
  const [storedVariance] = useState(() => toFieldText(rule?.variancePercent ?? '10', 0));
  const [variance, setVariance] = useState(storedVariance);

  const accountCurrency = accounts.find((a) => a.id === accountId)?.currency;
  const currency = rule?.currency ?? accountCurrency ?? me.household.baseCurrency;
  const weekly = frequency === 'WEEKLY' || frequency === 'BIWEEKLY';

  // The last charge and its pre-filled amount are worked out by the API, from the same schedule the rule is saved with.
  const scheduleStart = rule?.startDate ?? startDate;
  const previewParams = new URLSearchParams({ startDate: scheduleStart, frequency, endDate, billingTiming });
  if (!weekly) previewParams.set('dayOfMonth', day);
  // Read, never converted, while rendering: a half-typed amount («45,») is not a number yet, and a
  // conversion that throws here would take the whole form down (financial audit, FIN-046).
  const typedAmount = !variable && amount ? readField(amount, amountRule(currency), storedAmount) : null;
  if (typedAmount?.ok) previewParams.set('expectedAmount', typedAmount.value);
  // The API rounds the estimate to the minor units of this currency; without it, it assumes EUR (FIN-051).
  previewParams.set('currency', currency);
  const preview = useQuery<{ lastChargeDate: string; estimatedAmount: string | null }>({
    queryKey: queryKeys.recurringEndPreview.one(previewParams.toString()),
    queryFn: () =>
      api.get<{ lastChargeDate: string; estimatedAmount: string | null }>(`/finance/recurring/end-preview?${previewParams.toString()}`),
    enabled: Boolean(endDate) && Boolean(scheduleStart),
  });
  const computedEstimate = preview.data?.estimatedAmount ?? null;
  // Derived, not copied: until the owner edits it, the field shows the API's estimate for the current schedule.
  const shownEstimate = estimateEdited ? estimate : computedEstimate ? amountFieldText(computedEstimate, currency) : '';
  // The corrected estimate goes with a partial final charge only.
  // Converted when the form is sent, not while it is drawn (FIN-046).
  const endFieldsToSend = () =>
    endDate
      ? {
          billingTiming,
          endEstimate: billingTiming === 'ARREARS' && shownEstimate ? toApiDecimal(shownEstimate, amountRule(currency)) : undefined,
        }
      : undefined;

  const save = useMutation({
    mutationFn: () => {
      const common = {
        name,
        frequency,
        // eslint-disable-next-line no-restricted-syntax -- dia do mês, não é montante
        dayOfMonth: weekly ? undefined : Number(day),
        // eslint-disable-next-line no-restricted-syntax -- dias de tolerância, não é montante
        toleranceDays: Number(tolerance),
        variancePercent: toApiDecimal(variance, PERCENT, storedVariance),
      };
      if (rule) {
        return api.patch(`/finance/recurring/${rule.id}`, {
          ...common,
          expectedAmount: variable || !amount ? null : toApiDecimal(amount, amountRule(currency), storedAmount),
          categoryId: categoryId || null,
          accountId: accountId || null,
          contractId: contractId || null,
          responsiblePersonId: responsiblePersonId || null,
          // Empty removes the end date: the rule is open-ended again.
          endDate: endDate || null,
          ...endFieldsToSend(),
        });
      }
      return api.post('/finance/recurring', {
        ...common,
        currency,
        startDate,
        endDate: endDate || undefined,
        ...endFieldsToSend(),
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
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);

  return (
    <form
      className="card stack"
      style={{ marginBottom: 'var(--space-4)' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 ref={heading} tabIndex={-1} style={{ margin: 0 }}>
        {rule ? t('form.editTitle', { name: rule.name }) : t('form.createTitle')}
      </h2>
      <ErrorAlert error={save.error} />
      <ErrorAlert error={contracts.error} />
      <div className="form-row">
        <TextField label={t('form.name')} value={name} maxLength={120} onChange={setName} required />
        <SelectField label={t('form.frequency')} value={frequency} onChange={(v) => setFrequency(v as RecurringFrequency)}>
          {FREQUENCIES.map((f) => (
            <option key={f} value={f}>
              {t(`frequency.${f}`)}
            </option>
          ))}
        </SelectField>
        {!weekly && <TextField label={t('form.dayOfMonth')} type="number" min={1} max={31} value={day} onChange={setDay} required />}
        {!rule && <TextField label={t('form.startDate')} type="date" value={startDate} onChange={setStart} required />}
        <TextField label={t('form.endDate')} type="date" value={endDate} onChange={setEnd} />
        {endDate && (
          <SelectField label={t('form.billingTiming')} value={billingTiming} onChange={(v) => setBilling(v as 'ADVANCE' | 'ARREARS')}>
            <option value="ADVANCE">{t('form.billingAdvance')}</option>
            <option value="ARREARS">{t('form.billingArrears')}</option>
          </SelectField>
        )}
        {preview.data && (
          <p className="small muted" style={{ alignSelf: 'end' }}>
            {t('form.endPreview', { date: formatDate(preview.data.lastChargeDate, me.household.locale) })}
          </p>
        )}
        {endDate && billingTiming === 'ARREARS' && (
          <div className="field">
            <label htmlFor="rc-estimate">{t('form.endEstimate', { currency })}</label>
            <DecimalInput
              id="rc-estimate"
              value={shownEstimate}
              placeholder={t('form.amountPlaceholder')}
              onChange={(v) => {
                setEstimateEdited(true);
                setEstimate(v);
              }}
              rule={amountRule(currency)}
              prefilled={computedEstimate ? amountFieldText(computedEstimate, currency) : ''}
            />
          </div>
        )}
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor="rc-amount">{t('form.expected', { currency })}</label>
          <DecimalInput
            id="rc-amount"
            value={amount}
            placeholder={variable ? t('form.variablePlaceholder') : t('form.amountPlaceholder')}
            disabled={variable}
            onChange={setAmount}
            rule={amountRule(currency)}
            prefilled={storedAmount}
          />
          <label className="small row" style={{ gap: 'var(--space-2)' }}>
            <input type="checkbox" checked={variable} onChange={(e) => setVariable(e.target.checked)} /> {t('form.variable')}
          </label>
        </div>
        <SelectField label={t('form.category')} value={categoryId} onChange={setCategory}>
          <option value="">{t('form.noCategory')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.path}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('form.account')} value={accountId} onChange={setAccount}>
          <option value="">{t('form.anyAccount')}</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </SelectField>
      </div>
      <div className="form-row">
        <SelectField label={t('form.contract')} value={contractId} onChange={setContract} hint={t('form.contractHint', { currency })}>
          <option value="">{t('form.noContract')}</option>
          {(contracts.data ?? [])
            .filter((c) => c.currency === currency && (c.isActive || c.id === contractId))
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} — {c.provider.name}
              </option>
            ))}
        </SelectField>
        <PersonSelect
          label={t('form.responsible')}
          value={responsiblePersonId}
          onChange={setResponsible}
          emptyLabel={t('form.sharedExpense')}
        />
      </div>
      <div className="form-row">
        <TextField label={t('form.tolerance')} type="number" min={0} max={60} value={tolerance} onChange={setTolerance} required />
        <div className="field">
          <label htmlFor="rc-var">{t('form.variance')}</label>
          <DecimalInput id="rc-var" value={variance} onChange={setVariance} rule={PERCENT} prefilled={storedVariance} required />
        </div>
      </div>
      {rule && (
        <p className="small muted" style={{ margin: 0 }}>
          {t('form.editNote')}
        </p>
      )}
      <div className="row">
        <Button type="submit" busy={save.isPending} busyLabel={t('form.submitting')}>
          {rule ? t('form.submitEdit') : t('form.submitCreate')}
        </Button>
      </div>
    </form>
  );
}
