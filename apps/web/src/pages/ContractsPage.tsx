import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Category, type Me, type Transaction } from '../lib/api';
import {
  AUDIT_STATUS,
  FREQUENCY_LABELS,
  editable,
  endsWithin,
  type AuditResult,
  type ContractBill,
  type ContractItem,
  type ProviderFull,
  isWebLink,
} from '../lib/contracts';
import { formatDate, formatMoney, todayIso } from '../lib/format';
import { amountFieldText, amountRule, readDecimal, toApiDecimal } from '../lib/amount';
import { PersonSelect } from '../lib/people';
import { DecimalInput, ErrorAlert, MoneyField, UnsavedChangesGuard, useIsDirty } from '../ui';
import { BillSettlement } from './BillSettlement';
import { canWrite } from '../lib/permissions';

/**
 * Contratos e fornecedores, com a conferência contrato × fatura × banco.
 * A comparação e as explicações vêm da API; este ecrã só as mostra.
 */

function useRefresh() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ['contracts', 'providers', 'contract-bills', 'contract-audit', 'contract-history', 'inbox', 'inbox-counts']) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}

export function ContractsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const writable = canWrite(me);
  const [editing, setEditing] = useState<ContractItem | 'new' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showProviders, setShowProviders] = useState(false);
  const contracts = useQuery<ContractItem[]>({ queryKey: ['contracts'], queryFn: () => api.get<ContractItem[]>('/contracts') });
  const providers = useQuery<ProviderFull[]>({ queryKey: ['providers'], queryFn: () => api.get<ProviderFull[]>('/providers') });

  if (contracts.isLoading || providers.isLoading) return <div className="empty">A carregar…</div>;
  if (contracts.isError || providers.isError) return <ErrorAlert error={contracts.error ?? providers.error} />;

  const list = contracts.data ?? [];
  const suppliers = providers.data ?? [];
  const selected = list.find((c) => c.id === selectedId) ?? null;
  const today = todayIso();

  return (
    <>
      <div className="page-header">
        <h1>Contratos</h1>
        <div className="row">
          <button className="secondary" aria-expanded={showProviders} onClick={() => setShowProviders(!showProviders)}>
            Fornecedores
          </button>
          {writable && (
            <button disabled={!suppliers.some((p) => p.isActive)} onClick={() => setEditing(editing === 'new' ? null : 'new')}>
              Novo contrato
            </button>
          )}
        </div>
      </div>

      {/* Depois de criar o primeiro fornecedor o painel continua aberto. */}
      {(showProviders || (writable && suppliers.length === 0)) && (
        <Providers providers={suppliers} writable={writable} onSaved={() => setShowProviders(true)} />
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
          <p>Ainda não há contratos.</p>
          <p className="small">{suppliers.length === 0 ? 'Crie primeiro um fornecedor.' : 'Crie um contrato para conferir o que lhe cobram.'}</p>
        </div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Contrato</th>
                <th className="num">Esperado hoje</th>
                <th>Periodicidade</th>
                <th>Vigência</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className={c.isActive ? undefined : 'row--archived'}>
                  <td>
                    <strong>{c.name}</strong> {!c.isActive && <span className="badge badge--warning">Terminado</span>}
                    <div className="small muted">
                      {c.provider.name}
                      {c.category ? ` · ${c.category.name}` : ''}
                    </div>
                    <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                      <button className="secondary" aria-pressed={c.id === selectedId} onClick={() => setSelectedId(c.id === selectedId ? null : c.id)}>
                        Conferir cobranças
                      </button>
                      {writable && (
                        <button className="secondary" onClick={() => setEditing(c)}>
                          Editar
                        </button>
                      )}
                      {isWebLink(c.documentUrl) && (
                        <a className="button secondary" href={c.documentUrl} target="_blank" rel="noopener noreferrer">
                          Abrir contrato
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="num">
                    {c.priceType === 'VARIABLE' ? 'Variável' : c.expectedToday ? formatMoney(c.expectedToday, c.currency, locale) : '—'}
                    {c.discountAmount && (
                      <div className="small muted">
                        desconto {formatMoney(c.discountAmount, c.currency, locale)}
                        {c.promoEndsOn ? ` até ${formatDate(c.promoEndsOn, locale)}` : ''}
                      </div>
                    )}
                    {c.isActive && c.discountAmount && c.promoEndsOn && endsWithin(c.promoEndsOn, today, 60) && (
                      <span className="badge badge--warning">Desconto a terminar</span>
                    )}
                  </td>
                  <td className="muted">{FREQUENCY_LABELS[c.frequency] ?? c.frequency}</td>
                  <td className="muted">
                    {formatDate(c.startDate, locale)} → {c.endDate ? formatDate(c.endDate, locale) : 'sem fim'}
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

function Providers({ providers, writable, onSaved }: { providers: ProviderFull[]; writable: boolean; onSaved: () => void }) {
  const refresh = useRefresh();
  const [editing, setEditing] = useState<ProviderFull | null>(null);
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const reset = () => {
    setEditing(null);
    setName('');
    setNotes('');
  };
  const save = useMutation({
    mutationFn: () =>
      editing
        ? api.patch(`/providers/${editing.id}`, { name, notes: notes || null })
        : api.post('/providers', { name, notes: notes || undefined }),
    onSuccess: () => {
      onSaved();
      reset();
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (p: ProviderFull) => api.patch(`/providers/${p.id}`, { isActive: !p.isActive }),
    onSuccess: refresh,
  });

  const dirty = useIsDirty([name, notes]);
  return (
    <section className="card" style={{ marginBottom: 'var(--space-4)' }}>
      <h2>Fornecedores</h2>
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
          <label htmlFor="sup-name">{editing ? 'Nome (a editar)' : 'Nome do novo fornecedor'}</label>
          <input id="sup-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="sup-notes">Notas</label>
          <input id="sup-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </div>
        <div className="field" style={{ justifyContent: 'flex-end' }}>
          <div className="row">
            <button type="submit" disabled={save.isPending}>
              {editing ? 'Guardar' : 'Criar fornecedor'}
            </button>
            {editing && (
              <button type="button" className="secondary" onClick={reset}>
                Cancelar
              </button>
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
                    {p.name} {!p.isActive && <span className="badge badge--warning">Arquivado</span>}
                    <div className="small muted">
                      {p.contractCount} contrato(s) · {p.billCount} fatura(s){p.notes ? ` · ${p.notes}` : ''}
                    </div>
                    {writable && (
                      <div className="row" style={{ marginTop: 'var(--space-1)' }}>
                        <button
                          className="secondary"
                          onClick={() => {
                            setEditing(p);
                            setName(p.name);
                            setNotes(p.notes ?? '');
                          }}
                        >
                          Editar
                        </button>
                        <button className="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(p)}>
                          {p.isActive ? 'Arquivar' : 'Reativar'}
                        </button>
                      </div>
                    )}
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

type LockPreset = 'NONE' | '6' | '12' | '24' | 'CUSTOM';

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
  const refresh = useRefresh();
  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories/flat') });
  const [stored] = useState(() => ({
    contractedAmount: contract ? amountFieldText(contract.contractedAmount, contract.currency) : '',
    discountAmount: contract ? amountFieldText(contract.discountAmount, contract.currency) : '',
    toleranceAmount: contract ? amountFieldText(contract.toleranceAmount, contract.currency) : '0',
  }));
  const [f, setF] = useState({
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
  const priceChanged = Boolean(contract) && [f.priceType, f.contractedAmount, f.discountAmount, f.promoEndsOn, f.toleranceAmount].join('|') !== initialPrice;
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
        contractedAmount: fixed && f.contractedAmount ? toApiDecimal(f.contractedAmount, amountRule(f.currency), stored.contractedAmount) : empty,
        discountAmount: fixed && f.discountAmount ? toApiDecimal(f.discountAmount, amountRule(f.currency), stored.discountAmount) : empty,
        promoEndsOn: f.promoEndsOn || empty,
        toleranceAmount: toApiDecimal(f.toleranceAmount || '0', amountRule(f.currency), stored.toleranceAmount),
        currency: f.currency.toUpperCase(),
        frequency: f.frequency,
        startDate: f.startDate,
        endDate: f.endDate || empty,
        ...lockInFieldsFor(lockPreset, f.lockInUntil, empty),
        // Notice period in days: empty clears it on edit. Range checked by the API.
        noticePeriodDays: f.noticePeriodDays === '' ? empty : Number(f.noticePeriodDays),
        autoRenew: f.autoRenew,
        documentUrl: f.documentUrl.trim() || empty,
        // The API only returns a masked reference: send it only when typed again.
        customerRef: f.customerRef || undefined,
      };
      return contract
        ? api.patch(`/contracts/${contract.id}`, {
            ...common,
            isActive: f.isActive,
            ...(priceChanged ? { priceEffectiveFrom: priceFrom, confirmPastPrice: confirmPast || undefined } : {}),
          })
        : api.post('/contracts', common);
    },
    onSuccess: () => {
      refresh();
      onDone();
    },
  });

  const dirty = useIsDirty([JSON.stringify(f), priceFrom, confirmPast]);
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
      <h2>{contract ? 'Editar contrato' : 'Novo contrato'}</h2>
      <ErrorAlert error={save.error} />
      <ErrorAlert error={categories.error} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="ct-provider">Fornecedor</label>
          <select id="ct-provider" value={f.providerId} onChange={set('providerId')} required>
            {providers
              .filter((p) => p.isActive || p.id === f.providerId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="ct-name">Nome do contrato</label>
          <input id="ct-name" value={f.name} onChange={set('name')} required maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor="ct-category">Categoria</label>
          <select id="ct-category" value={f.categoryId} onChange={set('categoryId')}>
            <option value="">Sem categoria</option>
            {(categories.data ?? [])
              .filter((c) => c.type === 'EXPENSE' && c.parentId)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path}
                </option>
              ))}
          </select>
        </div>
        <PersonSelect label="Titular do contrato" value={f.holderPersonId} onChange={(v) => setF({ ...f, holderPersonId: v })} emptyLabel="Não indicado" />
        <PersonSelect label="Responsável pela despesa" value={f.responsiblePersonId} onChange={(v) => setF({ ...f, responsiblePersonId: v })} emptyLabel="Despesa partilhada" />
        <div className="field">
          <label htmlFor="ct-pricetype">Natureza</label>
          <select id="ct-pricetype" value={f.priceType} onChange={set('priceType')}>
            <option value="FIXED">Valor fixo</option>
            <option value="VARIABLE">Valor variável</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="ct-currency">Moeda</label>
          <input id="ct-currency" value={f.currency} onChange={set('currency')} required pattern="[A-Za-z]{3}" maxLength={3} />
        </div>
        <div className="field">
          <label htmlFor="ct-frequency">Periodicidade</label>
          <select id="ct-frequency" value={f.frequency} onChange={set('frequency')}>
            {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {fixed && (
          <>
            <div className="field">
              <label htmlFor="ct-amount">Valor por período, sem desconto</label>
              <DecimalInput id="ct-amount" value={f.contractedAmount} onChange={(v) => setF({ ...f, contractedAmount: v })} rule={amountRule(f.currency)} prefilled={stored.contractedAmount} />
            </div>
            <div className="field">
              <label htmlFor="ct-discount">Desconto por período</label>
              <DecimalInput id="ct-discount" value={f.discountAmount} onChange={(v) => setF({ ...f, discountAmount: v })} rule={amountRule(f.currency)} prefilled={stored.discountAmount} placeholder="Opcional" />
            </div>
            <div className="field">
              <label htmlFor="ct-promo">Desconto válido até</label>
              <input id="ct-promo" type="date" value={f.promoEndsOn} onChange={set('promoEndsOn')} />
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor="ct-tolerance">Diferença tolerada (sem alerta)</label>
          <DecimalInput id="ct-tolerance" value={f.toleranceAmount} onChange={(v) => setF({ ...f, toleranceAmount: v })} rule={amountRule(f.currency)} prefilled={stored.toleranceAmount} />
        </div>
        <div className="field">
          <label htmlFor="ct-start">Início</label>
          <input id="ct-start" type="date" value={f.startDate} onChange={set('startDate')} required />
        </div>
        <div className="field">
          <label htmlFor="ct-end">Fim</label>
          <input id="ct-end" type="date" value={f.endDate} onChange={set('endDate')} />
        </div>
        <div className="field">
          <label htmlFor="ct-lock-preset">Fidelização</label>
          <select
            id="ct-lock-preset"
            value={lockPreset}
            onChange={(e) => {
              const next = e.target.value as LockPreset;
              // Switching to a typed date keeps the date the fixed duration gave.
              if (next === 'CUSTOM') setF({ ...f, lockInUntil: lockInShown });
              setLockPreset(next);
            }}
          >
            <option value="NONE">Sem fidelização</option>
            <option value="6">6 meses</option>
            <option value="12">12 meses</option>
            <option value="24">24 meses</option>
            <option value="CUSTOM">Data personalizada</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="ct-lockin">Fim da fidelização</label>
          <input
            id="ct-lockin"
            type="date"
            value={lockInShown}
            disabled={lockPreset !== 'CUSTOM'}
            onChange={(e) => {
              setLockPreset('CUSTOM');
              setF({ ...f, lockInUntil: e.target.value });
            }}
          />
          {lockPreset !== 'CUSTOM' && lockPreset !== 'NONE' && lockInShown === '' && (
            <span className="small muted">Calculada a partir da data de início ao guardar.</span>
          )}
        </div>
        <div className="field">
          <label htmlFor="ct-notice">Pré-aviso (dias)</label>
          <input id="ct-notice" type="number" inputMode="numeric" min={0} max={730} step={1} value={f.noticePeriodDays} onChange={set('noticePeriodDays')} placeholder="Opcional" />
        </div>
        <div className="field">
          <label htmlFor="ct-autorenew">
            <input id="ct-autorenew" type="checkbox" checked={f.autoRenew} onChange={(e) => setF({ ...f, autoRenew: e.target.checked })} /> Renovação automática
          </label>
        </div>
        <div className="field">
          <label htmlFor="ct-doc">Ligação ao documento</label>
          <input id="ct-doc" type="url" value={f.documentUrl} onChange={set('documentUrl')} maxLength={2048} placeholder="https://… Opcional" />
          <p className="small muted">
            Link web para o documento onde está guardado (Paperless-ngx, NAS, etc.). O ficheiro não é copiado. Caminhos locais não abrem no browser.
          </p>
        </div>
        <div className="field">
          <label htmlFor="ct-ref">Referência de cliente</label>
          <input id="ct-ref" value={f.customerRef} onChange={set('customerRef')} maxLength={80} placeholder={contract?.customerRef ?? 'Opcional'} />
        </div>
        {contract && (
          <div className="field">
            <label htmlFor="ct-active">Estado</label>
            <select id="ct-active" value={f.isActive ? '1' : '0'} onChange={(e) => setF({ ...f, isActive: e.target.value === '1' })}>
              <option value="1">Ativo</option>
              <option value="0">Terminado</option>
            </select>
          </div>
        )}
      </div>
      {priceChanged && (
        <div className="stack">
          <div className="field">
            <label htmlFor="ct-price-from">Novo preço válido a partir de</label>
            <input
              id="ct-price-from"
              type="date"
              value={priceFrom}
              onChange={(e) => {
                setPriceFrom(e.target.value);
                // The confirmation was given for the previous date.
                setConfirmPast(false);
              }}
              required
            />
            <span className="small muted">
              As faturas de períodos anteriores continuam a ser comparadas com o preço que tinham.
              {lastPrice ? ` Último preço desde ${lastPrice}: usar essa data corrige-o.` : ''}
            </span>
          </div>
          {priceFrom < todayIso() && (
            <label className="row small">
              <input type="checkbox" style={{ width: 'auto' }} checked={confirmPast} onChange={(e) => setConfirmPast(e.target.checked)} />
              Confirmo que este preço muda as comparações de períodos passados desde essa data
            </label>
          )}
        </div>
      )}
      <div className="row">
        <button type="submit" disabled={save.isPending}>
          {save.isPending ? 'A guardar…' : contract ? 'Guardar' : 'Criar contrato'}
        </button>
        <button type="button" className="secondary" onClick={onDone}>
          Cancelar
        </button>
      </div>
      {contract && Boolean(contract.priceHistory?.length) && <PriceHistory contract={contract} />}
      {contract && <History contractId={contract.id} />}
    </form>
    </>
  );
}

function PriceHistory({ contract }: { contract: ContractItem }) {
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>Preços por data de início ({contract.priceHistory!.length})</summary>
      <ul className="small muted">
        {contract.priceHistory!.map((v, index) => (
          <li key={index}>
            Desde {v.effectiveFrom}:{' '}
            {v.priceType === 'VARIABLE' ? 'valor variável' : `${v.contractedAmount ? editable(v.contractedAmount) : 'sem valor'} ${contract.currency}`}
            {v.discountAmount ? `, desconto ${editable(v.discountAmount)}${v.discountEndsOn ? ` até ${v.discountEndsOn}` : ''}` : ''}
            {`, tolerância ${editable(v.toleranceAmount)}`}
            {v.superseded ? ' · substituído por uma correção' : ''}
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
function History({ contractId }: { contractId: string }) {
  const history = useInfiniteQuery({
    queryKey: ['contract-history', contractId],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.get<{ items: HistoryEvent[]; nextCursor: string | null }>(
        pageParam ? `/contracts/${contractId}/history?cursor=${pageParam}` : `/contracts/${contractId}/history`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const changes = (history.data?.pages.flatMap((p) => p.items) ?? []).filter((h) => h.changes);
  // A page may hold only untracked events: the next page can still hold a price change, so the
  // button stays whenever there is a next page, and the error alert is only for a real error.
  if (changes.length === 0 && !history.hasNextPage) return <ErrorAlert error={history.error} />;
  return (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary>Histórico de alterações ({changes.length})</summary>
      <ul className="small muted">
        {changes.map((h) => (
          <li key={h.occurredAt}>
            {h.occurredAt.slice(0, 10)} — {h.changes}
          </li>
        ))}
      </ul>
      {history.hasNextPage && (
        <button type="button" className="secondary small" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
          Mostrar mais alterações
        </button>
      )}
      <ErrorAlert error={history.error} />
    </details>
  );
}

/** Expenses in one currency that could be a bank debit, read page by page from the API (UI-008). */
function useDebitOptions(currency: string) {
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);

  const query = useQuery<{ items: Transaction[]; nextCursor: string | null }>({
    queryKey: ['transactions', 'debit-options', search, cursor],
    queryFn: () => {
      const q = new URLSearchParams();
      q.set('kind', 'EXPENSE');
      q.set('limit', '200');
      if (search) q.set('search', search);
      if (cursor) q.set('cursor', cursor);
      return api.get(`/transactions?${q.toString()}`);
    },
  });

  const options = (query.data?.items ?? []).filter((t) => t.currency === currency && !t.reversalOfId);
  const paging: DebitPaging = {
    currency,
    search,
    setSearch,
    cursor,
    setCursor,
    nextCursor: query.data?.nextCursor ?? null,
    loading: query.isLoading,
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
}

function DebitSelect({ id, label, value, onChange, options, locale, paging }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Transaction[];
  locale: string;
  paging: DebitPaging;
}) {
  const { currency, search, setSearch, cursor, setCursor, nextCursor, loading } = paging;
  // A choice that left the list (other page, other search, linked meanwhile) is
  // dropped: the screen must never send a debit the person no longer sees.
  const visible = options.some((t) => t.id === value);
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
        aria-label="Pesquisar débitos"
        placeholder="Pesquisar por descrição…"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          go(null);
        }}
        style={{ marginBottom: 'var(--space-2)' }}
      />
      <select id={id} value={visible ? value : ''} onChange={(e) => onChange(e.target.value)}>
        <option value="">Escolher débito…</option>
        {options.map((t) => (
          <option key={t.id} value={t.id}>
            {formatDate(t.date, locale)} · {t.description} · {formatMoney(t.amount, t.currency, locale)}
          </option>
        ))}
      </select>
      {loading ? (
        <p className="small muted" role="status">A carregar débitos…</p>
      ) : (
        options.length === 0 && (
          <p className="small muted" role="status">
            {cursor || nextCursor
              ? `Nenhum débito em ${currency} nesta página.`
              : search
                ? `Nenhum débito em ${currency} corresponde à pesquisa.`
                : `Sem débitos em ${currency}.`}
          </p>
        )
      )}
      {(cursor || nextCursor) && (
        <div className="form-row" style={{ marginTop: 'var(--space-2)', gap: 'var(--space-1)' }}>
          {cursor && (
            <button type="button" className="secondary small" onClick={() => go(null)}>
              ← Primeira página
            </button>
          )}
          {nextCursor && (
            <button type="button" className="secondary small" onClick={() => go(nextCursor)}>
              Próxima página →
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Checks({ me, contract }: { me: Me; contract: ContractItem }) {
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
        pageParam ? `/contracts/${contract.id}/bills?cursor=${pageParam}` : `/contracts/${contract.id}/bills`,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const billList = bills.data?.pages.flatMap((p) => p.items);

  return (
    <section className="card" style={{ marginTop: 'var(--space-4)' }} aria-label={`Cobranças de ${contract.name}`}>
      <h2>Conferir cobranças — {contract.name}</h2>
      <ErrorAlert error={bills.error ?? debitsError} />
      <div className="form-row">
        <div className="field">
          <label htmlFor="ck-bill">Com fatura</label>
          <select
            id="ck-bill"
            value={billId}
            onChange={(e) => {
              setBillId(e.target.value);
              setDebitId('');
            }}
          >
            <option value="">{billList?.length === 0 ? 'Sem faturas neste contrato' : 'Escolher fatura…'}</option>
            {(billList ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {formatDate(b.periodEnd, locale)} · {formatMoney(b.totalAmount, b.currency, locale)}
              </option>
            ))}
          </select>
          {bills.hasNextPage && (
            <button type="button" className="secondary small" style={{ marginTop: 'var(--space-2)' }} disabled={bills.isFetchingNextPage} onClick={() => void bills.fetchNextPage()}>
              Mostrar mais faturas
            </button>
          )}
        </div>
        {!billId && (
          <DebitSelect id="ck-debit" label="Débito sem fatura" value={debitId} onChange={setDebitId} options={options} locale={locale} paging={paging} />
        )}
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        As faturas registam-se em «Contas de serviços», escolhendo este contrato.
      </p>
      {billId && (
        <AuditPanel key={billId} path={`/bills/${billId}/audit`} locale={locale} billId={billId} options={options} paging={paging} writable={canWrite(me)} />
      )}
      {!billId && debitId && (
        <AuditPanel key={debitId} path={`/contracts/${contract.id}/debits/${debitId}/audit`} locale={locale} options={options} paging={paging} writable={canWrite(me)} />
      )}
    </section>
  );
}

/** Payments of a bill, with or without a contract: the bill is audited on its own (FIN-018). */
export function BillPayments({ billId, currency, locale, writable }: { billId: string; currency: string; locale: string; writable: boolean }) {
  const { options, error, paging } = useDebitOptions(currency);
  return (
    <div className="stack">
      <ErrorAlert error={error} />
      <AuditPanel path={`/bills/${billId}/audit`} locale={locale} billId={billId} options={options} paging={paging} writable={writable} />
    </div>
  );
}

function AuditPanel({ path, locale, billId, options, paging, writable }: {
  path: string;
  locale: string;
  billId?: string;
  options: Transaction[];
  paging: DebitPaging;
  writable: boolean;
}) {
  const refresh = useRefresh();
  const [toLink, setToLink] = useState('');
  const [share, setShare] = useState('');
  const audit = useQuery<AuditResult>({ queryKey: ['contract-audit', path], queryFn: () => api.get<AuditResult>(path) });
  const record = useMutation({ mutationFn: () => api.post<AuditResult>(path), onSuccess: refresh });
  const link = useMutation({
    mutationFn: (transactionId: string) =>
      // `r` exists whenever this can be pressed: the panel renders nothing without it.
      api.post(`/bills/${billId}/payments`, { transactionId, amount: share ? toApiDecimal(share, amountRule(audit.data!.currency)) : undefined }),
    onSuccess: () => {
      setToLink('');
      setShare('');
      record.reset();
      refresh();
    },
  });
  const unlink = useMutation({
    mutationFn: (transactionId: string) => api.del(`/bills/${billId}/payments/${transactionId}`),
    onSuccess: () => {
      record.reset();
      refresh();
    },
  });

  if (audit.isLoading) return <p className="empty small">A comparar…</p>;
  if (!audit.data) return <ErrorAlert error={audit.error} />;
  const r = audit.data;
  const status = AUDIT_STATUS[r.status];
  const money = (v: string | null) => (v === null ? '—' : formatMoney(v, r.currency, locale));
  const shareReadable = share === '' || readDecimal(share, amountRule(r.currency)).ok;
  const linked = new Set(r.payments.map((p) => p.transactionId));
  const linkable = options.filter((t) => !linked.has(t.id));
  // Only what the selector shows can be linked, even before its reset lands.
  const chosen = linkable.some((t) => t.id === toLink) ? toLink : '';

  return (
    <div className="stack">
      <ErrorAlert error={record.error ?? link.error ?? unlink.error} />
      <div className="grid grid--stats">
        <div>
          <div className="stat__label">Contratado</div>
          <div className="stat__value">{money(r.contracted)}</div>
        </div>
        <div>
          <div className="stat__label">Faturado</div>
          <div className="stat__value">{money(r.billed)}</div>
        </div>
        <div>
          <div className="stat__label">Debitado</div>
          <div className="stat__value">{money(r.debited)}</div>
        </div>
      </div>
      <div>
        <span className={`badge ${status.badge}`}>{status.label}</span>
      </div>
      {r.findings
        // With a bill, the settlement panel below asks the question itself.
        .filter((finding) => !(billId && finding.type === 'SETTLEMENT_PENDING'))
        .map((finding) => (
        <div className="alert alert--warning" key={finding.type}>
          <strong>{finding.title}.</strong> {finding.explanation}
        </div>
      ))}
      {billId && <BillSettlement billId={billId} locale={locale} writable={writable} />}
      {r.notes.map((note) => (
        <p className="small muted" style={{ margin: 0 }} key={note}>
          {note}
        </p>
      ))}

      {billId && (
        <>
          {r.payments.map((p) => (
            <div className="spread" key={p.transactionId}>
              <span className="small">
                {formatDate(p.date, locale)} · {p.description} · {money(p.amount)}
                {p.debitTotal && p.debitTotal !== p.amount ? ` de um débito de ${money(p.debitTotal)}` : ''} · {p.accounts.join(' + ')}
              </span>
              {writable && (
                <button className="secondary" disabled={unlink.isPending} onClick={() => unlink.mutate(p.transactionId)}>
                  Desligar
                </button>
              )}
            </div>
          ))}
          {writable && (
            <div className="form-row">
              <DebitSelect id="ck-link" label="Ligar um débito a esta fatura" value={toLink} onChange={setToLink} options={linkable} locale={locale} paging={paging} />
              <MoneyField
                currency={r.currency}
                label="Valor para esta fatura"
                value={share}
                onChange={setShare}
                placeholder="Todo o restante"
                hint="Preencha só se este débito pagar várias faturas."
              />
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button className="secondary" disabled={!chosen || !shareReadable || link.isPending} onClick={() => link.mutate(chosen)}>
                  Ligar débito
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <div className="row">
        {/* Também fecha alertas que deixaram de se verificar, por isso fica sempre disponível. */}
        {writable && (
          <button disabled={record.isPending} onClick={() => record.mutate()}>
            Atualizar «Precisa de atenção»
          </button>
        )}
        {record.data?.alerts && (
          <span className="small muted" role="status">
            {record.data.alerts.created + record.data.alerts.reopened > 0
              ? `${record.data.alerts.created + record.data.alerts.reopened} alerta(s) novo(s) ou reaberto(s).`
              : record.data.alerts.closed > 0
                ? `${record.data.alerts.closed} alerta(s) fechado(s).`
                : 'Sem alterações: nada é repetido.'}
          </span>
        )}
      </div>
    </div>
  );
}
