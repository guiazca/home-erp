import { ConfirmDialog, DecimalInput, ErrorAlert, UnsavedChangesGuard } from '../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type Me } from '../lib/api';
import { formatMoney, isNegative, todayIso } from '../lib/format';
import { amountFieldText, amountRule, toApiDecimal } from '../lib/amount';
import { StatusBadge } from '../lib/StatusBadge';
import { PersonSelect, personName, usePeople } from '../lib/people';
import { canWrite } from '../lib/permissions';

const TYPE_LABELS: Record<string, string> = {
  CHECKING: 'Conta corrente',
  SAVINGS: 'Poupança',
  CASH: 'Dinheiro',
  DIGITAL: 'Conta digital',
  WALLET: 'Carteira',
  CREDIT_CARD: 'Cartão de crédito',
  LOAN: 'Empréstimo',
  MORTGAGE: 'Crédito habitação',
  OTHER: 'Outro',
};

const ACCOUNT_TYPES = [
  { value: 'CHECKING', label: 'Conta corrente', kind: 'ASSET' },
  { value: 'SAVINGS', label: 'Poupança', kind: 'ASSET' },
  { value: 'CASH', label: 'Dinheiro', kind: 'ASSET' },
  { value: 'DIGITAL', label: 'Conta digital', kind: 'ASSET' },
  { value: 'WALLET', label: 'Carteira', kind: 'ASSET' },
] as const;

export function AccountsPage({ me }: { me: Me }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);

  const accountsQuery = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
  });
  const { data: accounts, isLoading } = accountsQuery;

  const [name, setName] = useState('');
  const [type, setType] = useState<string>('CHECKING');
  const [currency, setCurrency] = useState(me.preferences?.currency ?? me.household.baseCurrency);
  const [country, setCountry] = useState('PT');
  const [institutionName, setInstitutionName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [holderPersonId, setHolder] = useState('');
  const createDirty = name !== '' || institutionName !== '' || openingBalance !== '0' || holderPersonId !== '';

  const create = useMutation({
    mutationFn: () =>
      api.post('/accounts', {
        name,
        kind: 'ASSET',
        type,
        currency,
        country: country || undefined,
        institutionName: institutionName.trim() || undefined,
        holderPersonId: holderPersonId || undefined,
        openingBalance: toApiDecimal(openingBalance, amountRule(currency, true)),
        openingBalanceDate: todayIso(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setName('');
      setInstitutionName('');
      setOpeningBalance('0');
    },
  });

  const error = create.error instanceof ApiError ? create.error.problem : null;

  if (isLoading) return <div className="empty">A carregar…</div>;

  // Cartões alimentação não são contas bancárias: têm a sua própria página.
  const assets = accounts?.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT') ?? [];
  const liabilities = accounts?.filter((a) => a.kind === 'LIABILITY') ?? [];

  return (
    <>
      <div className="page-header">
        <h1>Contas</h1>
        {canWrite(me) && (
          <button onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Cancelar' : 'Nova conta'}
          </button>
        )}
      </div>

      {showForm && canWrite(me) && (
        <>
        <UnsavedChangesGuard dirty={createDirty} />
        <form
          className="card"
          style={{ marginBottom: 'var(--space-5)' }}
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          {error && (
            <div className="alert alert--error" role="alert">
              {error.detail ?? error.title}
            </div>
          )}

          <div className="form-row">
            <div className="field">
              <label htmlFor="acc-name">Nome</label>
              <input
                id="acc-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Conta Corrente"
              />
            </div>
            <div className="field">
              <label htmlFor="acc-type">Tipo</label>
              <select id="acc-type" value={type} onChange={(e) => setType(e.target.value)}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="acc-institution">Instituição</label>
              <input
                id="acc-institution"
                value={institutionName}
                onChange={(e) => setInstitutionName(e.target.value)}
                maxLength={100}
                placeholder="Millennium BCP"
              />
            </div>
            <div className="field">
              <label htmlFor="acc-currency">Moeda</label>
              <input
                id="acc-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
                required
                pattern="[A-Za-z]{3}"
              />
            </div>
            <div className="field">
              <label htmlFor="acc-country">País</label>
              <input
                id="acc-country"
                value={country}
                onChange={(e) => setCountry(e.target.value.toUpperCase())}
                maxLength={2}
                placeholder="PT"
              />
            </div>
            <PersonSelect label="Titular" value={holderPersonId} onChange={setHolder} />
            <div className="field">
              <label htmlFor="acc-balance">Saldo inicial</label>
              <DecimalInput
                id="acc-balance"
                value={openingBalance}
                onChange={setOpeningBalance}
                rule={amountRule(currency, true)}
                required
              />
            </div>
          </div>

          <button type="submit" disabled={create.isPending}>
            {create.isPending ? 'A criar…' : 'Criar conta'}
          </button>
        </form>
        </>
      )}

      {accountsQuery.isError ? (
        <div className="card">
          <ErrorAlert error={accountsQuery.error} />
        </div>
      ) : assets.length === 0 && liabilities.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há contas.</p>
          <p className="small">Crie a primeira para começar a registar movimentos.</p>
        </div>
      ) : (
        <div className="stack">
          <section className="card">
            <h2>Ativos</h2>
            {editing && <AccountEditor key={editing.id} account={editing} onClose={() => setEditing(null)} />}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Conta</th>
                    <th>Tipo / titular</th>
                    <th>Instituição</th>
                    <th>País</th>
                    <th>Moeda</th>
                    <th className="num">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((account) => (
                    <AccountRow key={account.id} account={account} locale={locale} onEdit={setEditing} writable={canWrite(me)} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {liabilities.length > 0 && (
            <section className="card">
              <h2>Passivos</h2>
              <p className="small muted" style={{ marginTop: 0 }}>
                Saldo negativo significa dívida.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Conta</th>
                      <th>Moeda</th>
                      <th className="num">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liabilities.map((account) => (
                      <tr key={account.id}>
                        <td>
                          {account.name} <StatusBadge status={account.status} />
                        </td>
                        <td className="muted">{account.currency}</td>
                        <td className={`num ${isNegative(account.currentBalance ?? account.balance) ? 'negative' : ''}`}>
                          <BalanceCell account={account} locale={locale} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}

function AccountRow({
  account,
  locale,
  onEdit,
  writable,
}: {
  account: Account;
  locale: string;
  onEdit: (a: Account) => void;
  writable: boolean;
}) {
  const queryClient = useQueryClient();
  const archived = account.status !== 'ACTIVE';
  const people = usePeople();

  const toggle = useMutation({
    mutationFn: () => api.post(`/accounts/${account.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? `Reativar a conta "${account.name}"?` : `Arquivar a conta "${account.name}"?`}
      confirmLabel={archived ? 'Reativar' : 'Arquivar'}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      <p>{archived ? 'Volta a aceitar movimentos.' : 'Deixa de aceitar novos movimentos. O saldo e o histórico mantêm-se e podem ser consultados; pode reativá-la quando quiser.'}</p>
    </ConfirmDialog>
  );

  const problem = toggle.error instanceof ApiError ? toggle.error.problem : null;

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {account.name} <StatusBadge status={account.status} />
        {/* Ações junto ao nome: ficam visíveis em ecrãs estreitos, onde a tabela faz scroll. */}
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(account)}>
              Editar
            </button>{' '}
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? 'Reativar' : 'Arquivar'}
            </button>
          </div>
        )}
        {confirmation}
        {problem && (
          <div className="alert alert--error" role="alert" style={{ marginTop: 'var(--space-2)' }}>
            {problem.detail ?? problem.title}
          </div>
        )}
      </td>
      <td className="muted">
        {TYPE_LABELS[account.type] ?? account.type}
        <div className="small">{personName(people.data, account.holderPersonId ?? null)}</div>
      </td>
      <td className="muted">{account.institutionName ?? '—'}</td>
      <td className="muted">{account.country ?? '—'}</td>
      <td className="muted">{account.currency}</td>
      <td className={`num ${isNegative(account.currentBalance ?? account.balance) ? 'negative' : ''}`}>
        <BalanceCell account={account} locale={locale} />
      </td>
    </tr>
  );
}

function AccountEditor({ account, onClose }: { account: Account; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(account.name);
  const [notes, setNotes] = useState(account.notes ?? '');
  const [institutionName, setInstitutionName] = useState(account.institutionName ?? '');
  const [storedBalance] = useState(() => amountFieldText(account.openingBalance ?? '0', account.currency));
  const [openingBalance, setOpeningBalance] = useState(storedBalance);
  const [holderPersonId, setHolder] = useState(account.holderPersonId ?? '');
  const canEditBalance = account.hasMovements === false;
  const editorDirty =
    name !== account.name ||
    notes !== (account.notes ?? '') ||
    institutionName !== (account.institutionName ?? '') ||
    openingBalance !== storedBalance ||
    holderPersonId !== (account.holderPersonId ?? '');

  const save = useMutation({
    mutationFn: () =>
      api.patch(`/accounts/${account.id}`, {
        name: name.trim(),
        notes,
        institutionName: institutionName.trim() || null,
        ...(holderPersonId !== (account.holderPersonId ?? '') ? { holderPersonId: holderPersonId || null } : {}),
        // Sent only when changed: what is stored is never rewritten by saving something else.
        ...(canEditBalance && openingBalance !== storedBalance
          ? { openingBalance: toApiDecimal(openingBalance, amountRule(account.currency, true)) }
          : {}),
        // Optimistic concurrency control: include the version to detect stale forms.
        ...(account.updatedAt ? { expectedUpdatedAt: account.updatedAt } : {}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      onClose();
    },
  });
  const problem = save.error instanceof ApiError ? save.error.problem : null;
  const isConflict = save.error instanceof ApiError && save.error.status === 409;

  return (
    <>
      <UnsavedChangesGuard dirty={editorDirty} />
    <form
      className="card"
      style={{ marginBottom: 'var(--space-5)' }}
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 style={{ marginTop: 0 }}>Editar conta</h2>
      {isConflict && (
        <div className="alert alert--error" role="alert">
          <strong>Dados desatualizados:</strong> {problem?.detail ?? 'Esta conta foi alterada noutro lugar.'}
          <br />
          <button
            type="button"
            className="secondary"
            style={{ marginTop: 'var(--space-2)' }}
            onClick={() => {
              onClose();
            }}
          >
            Fechar e recarregar
          </button>
        </div>
      )}
      {problem && !isConflict && (
        <div className="alert alert--error" role="alert">
          {problem.detail ?? problem.title}
        </div>
      )}
      <div className="form-row">
        <div className="field">
          <label htmlFor="ae-name">Nome</label>
          <input id="ae-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
        </div>
        <div className="field">
          <label htmlFor="ae-notes">Notas</label>
          <input id="ae-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
        </div>
        <div className="field">
          <label htmlFor="ae-institution">Instituição</label>
          <input
            id="ae-institution"
            value={institutionName}
            onChange={(e) => setInstitutionName(e.target.value)}
            maxLength={100}
          />
        </div>
        <PersonSelect label="Titular" value={holderPersonId} onChange={setHolder} />
        {canEditBalance && (
          <div className="field">
            <label htmlFor="ae-balance">Saldo inicial</label>
            <DecimalInput
              id="ae-balance"
              value={openingBalance}
              onChange={setOpeningBalance}
              rule={amountRule(account.currency, true)}
              prefilled={storedBalance}
              required
            />
          </div>
        )}
      </div>
      <p className="small muted">
        A moeda e o tipo não se alteram.{' '}
        {canEditBalance
          ? 'O saldo inicial pode ser alterado enquanto a conta não tem movimentos.'
          : 'O saldo inicial já não se altera: a conta tem movimentos e reescreveria o histórico.'}
      </p>
      <button type="submit" disabled={save.isPending || !name.trim()}>
        {save.isPending ? 'A guardar…' : 'Guardar'}
      </button>{' '}
      <button type="button" className="secondary" onClick={onClose}>
        Cancelar
      </button>
    </form>
    </>
  );
}

/** Today's balance; the projected one is shown only when movements dated after today make them differ. */
function BalanceCell({ account, locale }: { account: Account; locale: string }) {
  const current = account.currentBalance ?? account.balance;
  return (
    <>
      {formatMoney(current, account.currency, locale)}
      {current !== account.balance && (
        <div className="small muted">previsto {formatMoney(account.balance, account.currency, locale)}</div>
      )}
    </>
  );
}
