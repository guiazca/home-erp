import { useEffect, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type Category, type Me, type Transaction } from '../../../lib/api';
import {
  AUDIT_STATUS,
  FREQUENCY_LABELS,
  endsWithin,
  type AuditResult,
  type ContractBill,
  type ContractItem,
  type ProviderFull,
  isWebLink,
} from '../../../lib/contracts';
import { civilDateOf, formatDate, formatMoney, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, readDecimal, toApiDecimal } from '../../../lib/amount';
import { Alert, Button, ConfirmDialog, ErrorAlert, MoneyField, UnsavedChangesGuard, useFocusOnOpen, useIsDirty } from '../../../ui';
import { useDebouncedValue } from '../../../lib/use-debounced-value';
import { BillSettlement } from './BillSettlement';
import { canWrite } from '../../../lib/permissions';
import { ContractPartiesAndPrice } from './ContractPartiesAndPrice';
import { ContractPriceChange } from './ContractPriceChange';
import { ContractTermsFields } from './ContractTermsFields';
import type { ContractDraft, LockPreset } from './contract-draft';

/** Days ahead at which a promotion's end is flagged in the list (WEB-05-17: named, not a bare number). */
const CONTRACT_ENDING_WARNING_DAYS = 60;

/**
 * Contratos e fornecedores, com a conferência contrato × fatura × banco.
 * A comparação e as explicações vêm da API; este ecrã só as mostra.
 */

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of [
      'contracts',
      'providers',
      'contract-bills',
      'contract-audit',
      'contract-history',
      'provider-history',
      'inbox',
      'inbox-counts',
      'budget',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function ContractsPage({ me }: { me: Me }) {
  const { t } = useTranslation('contracts');
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [editing, setEditing] = useState<ContractItem | 'new' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showProviders, setShowProviders] = useState(false);
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/finance/contracts') });
  const providers = useQuery<ProviderFull[]>({ queryKey: ['providers'], queryFn: () => api.get<ProviderFull[]>('/finance/providers') });

  if (contracts.isLoading || providers.isLoading) return <div className="empty">{t('loading')}</div>;
  if (contracts.isError || providers.isError) return <ErrorAlert error={contracts.error ?? providers.error} />;

  const list = contracts.data ?? [];
  const suppliers = providers.data ?? [];
  const selected = list.find((c) => c.id === selectedId) ?? null;
  const today = todayIso();

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        <div className="row">
          <Button variant="secondary" aria-expanded={showProviders} onClick={() => setShowProviders(!showProviders)}>
            {t('providersButton')}
          </Button>
          {writable && (
            <Button disabled={!suppliers.some((p) => p.isActive)} onClick={() => setEditing(editing === 'new' ? null : 'new')}>
              {t('newContract')}
            </Button>
          )}
        </div>
      </div>

      {/* Depois de criar o primeiro fornecedor o painel continua aberto. */}
      {(showProviders || (writable && suppliers.length === 0)) && (
        <Providers providers={suppliers} writable={writable} locale={locale} onSaved={() => setShowProviders(true)} />
      )}
      {editing && writable && (
        <ContractForm
          key={editing === 'new' ? 'new' : editing.id}
          me={me}
          contract={editing === 'new' ? null : editing}
          providers={suppliers}
          onDone={() => setEditing(null)}
        />
      )}

      {list.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{suppliers.length === 0 ? t('empty.noProvider') : t('empty.hint')}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('columns.contract')}</th>
                <th className="num">{t('columns.expectedToday')}</th>
                <th>{t('columns.frequency')}</th>
                <th>{t('columns.term')}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.isActive ? undefined : 'row--archived'}>
                  <td>
                    <strong>{c.name}</strong> {!c.isActive && <span className="badge badge--warning">{t('row.terminated')}</span>}
                    <div className="small muted">
                      {c.provider.name}
                      {c.category ? ` · ${c.category.name}` : ''}
                    </div>
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      <Button
                        variant="secondary"
                        aria-pressed={c.id === selectedId}
                        onClick={() => setSelectedId(c.id === selectedId ? null : c.id)}
                      >
                        {t('row.checkBills')}
                      </Button>
                      {writable && (
                        <Button variant="secondary" onClick={() => setEditing(c)}>
                          {t('row.edit')}
                        </Button>
                      )}
                      {isWebLink(c.documentUrl) && (
                        <a className="button secondary" href={c.documentUrl} target="_blank" rel="noopener noreferrer">
                          {t('row.openContract')}
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="num">
                    {c.priceType === 'VARIABLE'
                      ? t('row.variable')
                      : c.expectedToday
                        ? formatMoney(c.expectedToday, c.currency, locale)
                        : '—'}
                    {c.discountAmount && (
                      <div className="small muted">
                        {t('row.discount', { amount: formatMoney(c.discountAmount, c.currency, locale) })}
                        {c.promoEndsOn ? t('row.discountUntil', { date: formatDate(c.promoEndsOn, locale) }) : ''}
                      </div>
                    )}
                    {c.isActive && c.discountAmount && c.promoEndsOn && endsWithin(c.promoEndsOn, today, CONTRACT_ENDING_WARNING_DAYS) && (
                      <span className="badge badge--warning">{t('row.discountEnding')}</span>
                    )}
                  </td>
                  <td className="muted">{FREQUENCY_LABELS[c.frequency] ?? c.frequency}</td>
                  <td className="muted">
                    {formatDate(c.startDate, locale)} → {c.endDate ? formatDate(c.endDate, locale) : t('columns.noEnd')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && <Checks key={selected.id} me={me} contract={selected} />}
    </>
  );
}

function Providers({
  providers,
  writable,
  locale,
  onSaved,
}: {
  providers: ProviderFull[];
  writable: boolean;
  locale: string;
  onSaved: () => void;
}) {
  const { t } = useTranslation('contracts');
  const refresh = useRefresh();
  const [editing, setEditing] = useState<ProviderFull | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [serviceType, setServiceType] = useState('');
  const [country, setCountry] = useState('');
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const reset = () => {
    setEditing(null);
    setName('');
    setNotes('');
    setServiceType('');
    setCountry('');
    // The cancel button leaves the page with the focus: the name field is where the next step is.
    nameField.current?.focus();
  };
  const save = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/finance/providers/${editing.id}`, {
            name,
            notes: notes || null,
            serviceType: serviceType || null,
            country: country ? country.toUpperCase() : null,
          })
        : api.post('/finance/providers', {
            name,
            notes: notes || undefined,
            serviceType: serviceType || undefined,
            // Same normalisation as the edit (WEB-05-08): upper case, so a code never depends on the path.
            country: country ? country.toUpperCase() : undefined,
          }),
    onSuccess: () => {
      onSaved();
      reset();
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (p: ProviderFull) => api.patch(`/finance/providers/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
  });

  const dirty = useIsDirty([name, notes, serviceType, country]);
  return (
    <section className="card" style={{ marginBottom: 'var(--space-4)' }}>
      <h2>{t('providers.title')}</h2>
      <ErrorAlert error={save.error ?? toggle.error} />
      {writable && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="field">
              <label htmlFor="sup-name">{editing ? t('providers.nameEdit') : t('providers.nameNew')}</label>
              <input id="sup-name" ref={nameField} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="sup-notes">{t('providers.notes')}</label>
              <input id="sup-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
            </div>
            <div className="field">
              <label htmlFor="sup-service">{t('providers.serviceType')}</label>
              <input id="sup-service" value={serviceType} onChange={(e) => setServiceType(e.target.value)} maxLength={40} />
            </div>
            <div className="field">
              <label htmlFor="sup-country">{t('providers.country')}</label>
              <input
                id="sup-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                maxLength={2}
                pattern="[A-Za-z]{2}"
                title={t('providers.countryHint')}
              />
            </div>
            <div className="field" style={{ justifyContent: 'flex-end' }}>
              <div className="row">
                <Button type="submit" busy={save.isPending} busyLabel={t('saving')}>
                  {editing ? t('save') : t('providers.create')}
                </Button>
                {editing && (
                  <Button type="button" variant="secondary" onClick={reset}>
                    {t('cancel')}
                  </Button>
                )}
              </div>
            </div>
          </form>
        </>
      )}
      {providers.length > 0 && (
        <div className="table-wrap">
          <table>
            <tbody>
              {providers.map((p) => (
                <tr key={p.id} className={p.isActive ? undefined : 'row--archived'}>
                  <td>
                    {p.name} {!p.isActive && <span className="badge badge--warning">{t('providers.archived')}</span>}
                    <div className="small muted">
                      {t('providers.counts', { contracts: p.contractCount, bills: p.billCount })}
                      {p.notes ? ` · ${p.notes}` : ''}
                    </div>
                    {writable && (
                      <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditing(p);
                            setName(p.name);
                            setNotes(p.notes ?? '');
                            setServiceType(p.serviceType ?? '');
                            setCountry(p.country ?? '');
                            nameField.current?.focus();
                          }}
                        >
                          {t('row.edit')}
                        </Button>
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                          {p.isActive ? t('providers.archive') : t('providers.reactivate')}
                        </Button>
                      </div>
                    )}
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      <Button
                        variant="secondary"
                        aria-expanded={historyOf === p.id}
                        onClick={() => setHistoryOf(historyOf === p.id ? null : p.id)}
                      >
                        {t('providers.history.open')}
                      </Button>
                    </div>
                    {historyOf === p.id && <ProviderHistory providerId={p.id} locale={locale} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Audit actions of a supplier, with their label key. Any other action is shown as it comes. */
const PROVIDER_ACTION_KEYS: Record<string, string> = {
  'provider.created': 'created',
  'provider.updated': 'updated',
  'provider.archived': 'archived',
  'provider.reactivated': 'reactivated',
};
const PROVIDER_FIELDS = new Set(['name', 'serviceType', 'country', 'notes', 'isActive']);

interface ProviderHistoryEvent {
  action: string;
  occurredAt: string;
  changedFields: string[];
}

/** Audit trail of one supplier, page by page (DE-12). Shows the names of the changed fields, never their values. */
/**
 * One cursor-paged history («Mostrar mais»), shared by the provider and the contract histories
 * (WEB-05-07: the same pattern was written twice and had already diverged).
 */
function usePagedHistory<T>(queryKey: readonly unknown[], path: string) {
  return useInfiniteQuery({
    queryKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: T[]; nextCursor: string | null }>(pageParam ? `${path}?cursor=${encodeURIComponent(pageParam)}` : path),
    getNextPageParam: (last) => last.nextCursor,
  });
}

function ProviderHistory({ providerId, locale }: { providerId: string; locale: string }) {
  const { t } = useTranslation('contracts');
  const history = usePagedHistory<ProviderHistoryEvent>(['provider-history', providerId], `/finance/providers/${providerId}/history`);
  const events = history.data?.pages.flatMap((p) => p.items) ?? [];
  if (history.isLoading) return <div className="small muted">{t('loading')}</div>;
  if (history.isError) return <ErrorAlert error={history.error} />;
  if (events.length === 0) return <div className="small muted">{t('providers.history.empty')}</div>;
  return (
    <div style={{ marginTop: 'var(--space-2)' }}>
      <ul className="small muted">
        {events.map((e, i) => (
          // The list only grows at the end, so the position is a stable key.
          <li key={i}>
            {/* WEB-05-12: the civil day of the household, not the UTC day of the instant. */}
            {formatDate(civilDateOf(e.occurredAt), locale)} —{' '}
            {PROVIDER_ACTION_KEYS[e.action]
              ? t(`providers.history.actions.${PROVIDER_ACTION_KEYS[e.action]}`)
              : t('providers.history.actions.other')}
            {e.changedFields.length > 0 && (
              <>
                {' '}
                (
                {e.changedFields
                  .filter((f) => PROVIDER_FIELDS.has(f))
                  .map((f) => t(`providers.history.fields.${f}`))
                  .join(', ')}
                )
              </>
            )}
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button variant="secondary" className="small" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {t('history.more')}
        </Button>
      )}
      <ErrorAlert error={history.error} />
    </div>
  );
}

function lockPresetOf(contract: ContractItem | null): LockPreset {
  if (!contract?.lockInUntil) return 'NONE';
  const months = contract.lockInMonths;
  return months === 6 || months === 12 || months === 24 ? (String(months) as LockPreset) : 'CUSTOM';
}

/** The date the field shows. A fixed duration shows the end the API stored, while it is unchanged. */
function lockInShownFor(preset: LockPreset, contract: ContractItem | null, typed: string, startDate: string): string {
  if (preset === 'CUSTOM') return typed;
  if (preset === 'NONE' || !contract?.lockInUntil || lockPresetOf(contract) !== preset) return '';
  // The stored end belongs to the stored start date: once the start changes, the API counts a new end on save.
  return startDate === contract.startDate ? contract.lockInUntil : '';
}

/** What the request says about the lock-in. A fixed duration is sent as months: the API counts the end. */
function lockInFieldsFor(preset: LockPreset, typed: string, empty: null | undefined) {
  if (preset === 'NONE') return { lockInUntil: empty };
  if (preset === 'CUSTOM') return { lockInUntil: typed || empty };
  // eslint-disable-next-line no-restricted-syntax -- meses de fidelização, não é montante
  return { lockInMonths: Number(preset) };
}

function ContractForm({
  me,
  contract,
  providers,
  onDone,
}: {
  me: Me;
  contract: ContractItem | null;
  providers: ProviderFull[];
  onDone: () => void;
}) {
  const { t } = useTranslation('contracts');
  const refresh = useRefresh();
  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/finance/categories/flat') });
  const [stored] = useState(() => ({
    contractedAmount: contract ? amountFieldText(contract.contractedAmount, contract.currency) : '',
    discountAmount: contract ? amountFieldText(contract.discountAmount, contract.currency) : '',
    toleranceAmount: contract ? amountFieldText(contract.toleranceAmount, contract.currency) : '0',
  }));
  const [f, setF] = useState<ContractDraft>({
    providerId: contract?.provider.id ?? providers.find((p) => p.isActive)?.id ?? '',
    name: contract?.name ?? '',
    categoryId: contract?.category?.id ?? '',
    holderPersonId: contract?.holderPersonId ?? '',
    responsiblePersonId: contract?.responsiblePersonId ?? '',
    priceType: contract?.priceType ?? 'FIXED',
    contractedAmount: stored.contractedAmount,
    currency: contract?.currency ?? me.household.baseCurrency,
    frequency: contract?.frequency ?? 'MONTHLY',
    startDate: contract?.startDate ?? todayIso(),
    endDate: contract?.endDate ?? '',
    lockInUntil: contract?.lockInUntil ?? '',
    noticePeriodDays: contract?.noticePeriodDays == null ? '' : String(contract.noticePeriodDays),
    autoRenew: contract?.autoRenew ?? false,
    documentUrl: contract?.documentUrl ?? '',
    discountAmount: stored.discountAmount,
    promoEndsOn: contract?.promoEndsOn ?? '',
    toleranceAmount: stored.toleranceAmount,
    customerRef: '',
    isActive: contract?.isActive ?? true,
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [key]: e.target.value });
  // Lock-in: a fixed duration follows the start date; «custom» keeps a typed date.
  const [lockPreset, setLockPreset] = useState<LockPreset>(() => lockPresetOf(contract));
  const lockInShown = lockInShownFor(lockPreset, contract, f.lockInUntil, f.startDate);
  const fixed = f.priceType === 'FIXED';
  // A change of price starts on a date (D13): earlier periods keep their price.
  const [initialPrice] = useState(() => [f.priceType, f.contractedAmount, f.discountAmount, f.promoEndsOn, f.toleranceAmount].join('|'));
  const priceChanged =
    Boolean(contract) && [f.priceType, f.contractedAmount, f.discountAmount, f.promoEndsOn, f.toleranceAmount].join('|') !== initialPrice;
  const [priceFrom, setPriceFrom] = useState(todayIso());
  const [confirmPast, setConfirmPast] = useState(false);
  const lastPrice = contract?.priceHistory?.filter((v) => !v.superseded).at(-1)?.effectiveFrom;

  const save = useMutation({
    mutationFn: () => {
      // Empty optional fields clear the value on edit and are omitted on create.
      const empty = contract ? null : undefined;
      const common = {
        providerId: f.providerId,
        name: f.name,
        categoryId: f.categoryId || empty,
        holderPersonId: f.holderPersonId || empty,
        responsiblePersonId: f.responsiblePersonId || empty,
        priceType: f.priceType,
        contractedAmount:
          fixed && f.contractedAmount ? toApiDecimal(f.contractedAmount, amountRule(f.currency), stored.contractedAmount) : empty,
        discountAmount: fixed && f.discountAmount ? toApiDecimal(f.discountAmount, amountRule(f.currency), stored.discountAmount) : empty,
        promoEndsOn: f.promoEndsOn || empty,
        toleranceAmount: toApiDecimal(f.toleranceAmount || '0', amountRule(f.currency), stored.toleranceAmount),
        currency: f.currency.toUpperCase(),
        frequency: f.frequency,
        startDate: f.startDate,
        endDate: f.endDate || empty,
        ...lockInFieldsFor(lockPreset, f.lockInUntil, empty),
        // Notice period in days: empty clears it on edit. Range checked by the API.
        // eslint-disable-next-line no-restricted-syntax -- dias de aviso, não é montante
        noticePeriodDays: f.noticePeriodDays === '' ? empty : Number(f.noticePeriodDays),
        autoRenew: f.autoRenew,
        documentUrl: f.documentUrl.trim() || empty,
        // The API only returns a masked reference: send it only when typed again.
        customerRef: f.customerRef || undefined,
      };
      return contract
        ? api.patch(`/finance/contracts/${contract.id}`, {
            ...common,
            isActive: f.isActive,
            ...(priceChanged ? { priceEffectiveFrom: priceFrom, confirmPastPrice: confirmPast || undefined } : {}),
          })
        : api.post('/finance/contracts', common);
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  // WEB-05-02: the lock-in preset is part of the form too; choosing a fixed duration alone is a change.
  const dirty = useIsDirty([JSON.stringify(f), priceFrom, confirmPast, lockPreset]);
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
      <form
        className="card"
        style={{ marginBottom: 'var(--space-4)' }}
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 ref={heading} tabIndex={-1}>
          {contract ? t('form.editTitle') : t('form.createTitle')}
        </h2>
        <ErrorAlert error={save.error} />
        <ErrorAlert error={categories.error} />
        <div className="form-row">
          <ContractPartiesAndPrice
            f={f}
            set={set}
            setF={setF}
            providers={providers}
            categories={categories}
            fixed={fixed}
            stored={stored}
          />
          <ContractTermsFields
            f={f}
            set={set}
            setF={setF}
            stored={stored}
            contract={contract}
            lockPreset={lockPreset}
            setLockPreset={setLockPreset}
            lockInUntil={lockInShown}
          />
        </div>
        {priceChanged && (
          <ContractPriceChange
            priceFrom={priceFrom}
            setPriceFrom={setPriceFrom}
            confirmPast={confirmPast}
            setConfirmPast={setConfirmPast}
            lastPrice={lastPrice}
          />
        )}
        <div className="row">
          <Button type="submit" busy={save.isPending} busyLabel={t('saving')}>
            {contract ? t('save') : t('form.create')}
          </Button>
          <Button type="button" variant="secondary" onClick={onDone}>
            {t('cancel')}
          </Button>
        </div>
        {contract && Boolean(contract.priceHistory?.length) && <PriceHistory contract={contract} locale={me.household.locale} />}
        {contract && <History contractId={contract.id} locale={me.household.locale} />}
      </form>
    </>
  );
}

function PriceHistory({ contract, locale }: { contract: ContractItem; locale: string }) {
  const { t } = useTranslation('contracts');
  const prices = contract.priceHistory ?? [];
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>{t('priceHistory.summary', { count: prices.length })}</summary>
      <ul className="small muted">
        {prices.map((v, index) => (
          <li key={index}>
            {t('priceHistory.entry', {
              date: formatDate(v.effectiveFrom, locale),
              price:
                v.priceType === 'VARIABLE'
                  ? t('priceHistory.variable')
                  : v.contractedAmount
                    ? formatMoney(v.contractedAmount, contract.currency, locale)
                    : t('priceHistory.noValue'),
              discount: v.discountAmount
                ? t('priceHistory.discount', {
                    amount: formatMoney(v.discountAmount, contract.currency, locale),
                    until: v.discountEndsOn ? t('priceHistory.discountUntil', { date: formatDate(v.discountEndsOn, locale) }) : '',
                  })
                : '',
              tolerance: formatMoney(v.toleranceAmount, contract.currency, locale),
              superseded: v.superseded ? t('priceHistory.superseded') : '',
            })}
          </li>
        ))}
      </ul>
    </details>
  );
}

interface HistoryEvent {
  action: string;
  occurredAt: string;
  changes: string | null;
}

/** Audit trail of the contract, page by page (DE-12): «Mostrar mais» reads the next page. */
function History({ contractId, locale }: { contractId: string; locale: string }) {
  const { t } = useTranslation('contracts');
  const history = usePagedHistory<HistoryEvent>(['contract-history', contractId], `/finance/contracts/${contractId}/history`);
  const changes = (history.data?.pages.flatMap((p) => p.items) ?? []).filter((h) => h.changes);
  if (history.isLoading) return <div className="small muted">{t('loading')}</div>;
  // A page may hold only untracked events: the next page can still hold a price change, so the
  // button stays whenever there is a next page, and the error alert is only for a real error.
  if (changes.length === 0 && !history.hasNextPage) {
    return history.isError ? <ErrorAlert error={history.error} /> : <div className="small muted">{t('history.empty')}</div>;
  }
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>{t('history.summary', { count: changes.length })}</summary>
      <ul className="small muted">
        {changes.map((h, index) => (
          // The list only grows at the end; an occurredAt can repeat when one save writes two events (WEB-05-11).
          <li key={index}>
            {formatDate(civilDateOf(h.occurredAt), locale)} — {h.changes}
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <Button variant="secondary" className="small" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          {t('history.more')}
        </Button>
      )}
      <ErrorAlert error={history.error} />
    </details>
  );
}

/** Expenses in one currency that could be a bank debit, read page by page from the API (UI-008). */
function useDebitOptions(currency: string) {
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  // One request per pause in typing, not per key (WEB-05-06).
  const debouncedSearch = useDebouncedValue(search, 300);

  // Which expenses can be a bank debit (currency, no reversals) is decided by the API, page by page:
  // filtering the page here would show «none» while the next page had some.
  const query = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: ['transactions', 'debit-options', currency, debouncedSearch, cursor],
    queryFn: () => {
      const q = new URLSearchParams();
      q.set('kind', 'EXPENSE');
      q.set('currency', currency);
      q.set('excludeReversals', 'true');
      q.set('limit', '200');
      if (debouncedSearch) q.set('search', debouncedSearch);
      if (cursor) q.set('cursor', cursor);
      return api.get(`/finance/transactions?${q.toString()}`);
    },
  });

  const options = query.data?.items ?? [];
  const paging: DebitPaging = {
    currency,
    search,
    setSearch,
    cursor,
    setCursor,
    nextCursor: query.data?.nextCursor ?? null,
    loading: query.isLoading,
    failed: query.isError,
  };
  return { options, error: query.error, paging };
}

interface DebitPaging {
  currency: string;
  search: string;
  setSearch: (s: string) => void;
  cursor: string | null;
  setCursor: (c: string | null) => void;
  nextCursor: string | null;
  loading: boolean;
  failed: boolean;
}

function DebitSelect({
  id,
  label,
  value,
  onChange,
  options,
  locale,
  paging,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Transaction[];
  locale: string;
  paging: DebitPaging;
}) {
  const { t } = useTranslation('contracts');
  const { currency, search, setSearch, cursor, setCursor, nextCursor, loading, failed } = paging;
  // A choice that left the list (other page, other search, linked meanwhile) is
  // dropped: the screen must never send a debit the person no longer sees.
  const visible = options.some((tx) => tx.id === value);
  useEffect(() => {
    if (value && !visible) onChange('');
  }, [value, visible, onChange]);

  const go = (c: string | null) => {
    setCursor(c);
    onChange('');
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        type="search"
        aria-label={t('debit.search')}
        placeholder={t('debit.searchPlaceholder')}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          go(null);
        }}
        style={{ marginBottom: 'var(--space-2)' }}
      />
      <select id={id} value={visible ? value : ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('debit.choose')}</option>
        {options.map((tx) => (
          <option key={tx.id} value={tx.id}>
            {formatDate(tx.date, locale)} · {tx.description} · {formatMoney(tx.amount, tx.currency, locale)}
          </option>
        ))}
      </select>
      {loading ? (
        <p className="small muted" role="status">
          {t('debit.loading')}
        </p>
      ) : failed ? (
        // WEB-05-06: «none» is only said when the request worked; a failure is not an empty result.
        <p className="small muted" role="alert">
          {t('debit.failed')}
        </p>
      ) : (
        options.length === 0 && (
          <p className="small muted" role="status">
            {cursor || nextCursor
              ? t('debit.noneOnPage', { currency })
              : search
                ? t('debit.noneMatches', { currency })
                : t('debit.none', { currency })}
          </p>
        )
      )}
      {(cursor || nextCursor) && (
        <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
          {cursor && (
            <Button variant="secondary" className="small" onClick={() => go(null)}>
              {t('debit.firstPage')}
            </Button>
          )}
          {nextCursor && (
            <Button variant="secondary" className="small" onClick={() => go(nextCursor)}>
              {t('debit.nextPage')}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Checks({ me, contract }: { me: Me; contract: ContractItem }) {
  const { t } = useTranslation('contracts');
  const locale = me.household.locale;
  const [billId, setBillId] = useState('');
  const [debitId, setDebitId] = useState('');
  const { options, error: debitsError, paging } = useDebitOptions(contract.currency);
  // Bills page by page (DE-12): a contract with many bills must still reach every one.
  const bills = useInfiniteQuery({
    queryKey: ['contract-bills', contract.id],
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
  const refresh = useRefresh();
  const [toLink, setToLink] = useState('');
  const [share, setShare] = useState('');
  // The payment whose unlink the user is confirming, with its reason (FIN-27).
  const [unlinking, setUnlinking] = useState<string | null>(null);
  const audit = useQuery<AuditResult>({ queryKey: ['contract-audit', path], queryFn: () => api.get<AuditResult>(path) });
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
