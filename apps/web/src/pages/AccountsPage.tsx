import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Account, type Me } from '../lib/api';
import { formatMoney, isNegative, todayIso, dec } from '../lib/format';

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

  const { data: accounts, isLoading } = useQuery<Account[]>({
    queryKey: ['accounts'],
    queryFn: () => api.get<Account[]>('/accounts'),
  });

  const [name, setName] = useState('');
  const [type, setType] = useState<string>('CHECKING');
  const [currency, setCurrency] = useState(me.household.baseCurrency);
  const [country, setCountry] = useState('PT');
  const [openingBalance, setOpeningBalance] = useState('0.00');

  const create = useMutation({
    mutationFn: () =>
      api.post('/accounts', {
        name,
        kind: 'ASSET',
        type,
        currency,
        country: country || undefined,
        openingBalance: dec(openingBalance),
        openingBalanceDate: todayIso(),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setShowForm(false);
      setName('');
      setOpeningBalance('0.00');
    },
  });

  const error = create.error instanceof ApiError ? create.error.problem : null;

  if (isLoading) return <div className="empty">A carregar…</div>;

  const assets = accounts?.filter((a) => a.kind === 'ASSET') ?? [];
  const liabilities = accounts?.filter((a) => a.kind === 'LIABILITY') ?? [];

  return (
    <>
      <div className="page-header">
        <h1>Contas</h1>
        <button onClick={() => setShowForm(!showForm)}>
          {showForm ? 'Cancelar' : 'Nova conta'}
        </button>
      </div>

      {showForm && (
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
            <div className="field">
              <label htmlFor="acc-balance">Saldo inicial</label>
              <input
                id="acc-balance"
                value={openingBalance}
                onChange={(e) => setOpeningBalance(e.target.value)}
                inputMode="decimal"
                pattern="-?\d+([.,]\d{1,2})?"
                required
              />
            </div>
          </div>

          <button type="submit" disabled={create.isPending}>
            {create.isPending ? 'A criar…' : 'Criar conta'}
          </button>
        </form>
      )}

      {assets.length === 0 && liabilities.length === 0 ? (
        <div className="card empty">
          <p>Ainda não há contas.</p>
          <p className="small">Crie a primeira para começar a registar movimentos.</p>
        </div>
      ) : (
        <div className="stack">
          <section className="card">
            <h2>Ativos</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Conta</th>
                    <th>Instituição</th>
                    <th>País</th>
                    <th>Moeda</th>
                    <th className="num">Saldo</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((account) => (
                    <tr key={account.id}>
                      <td>{account.name}</td>
                      <td className="muted">{account.institutionName ?? '—'}</td>
                      <td className="muted">{account.country ?? '—'}</td>
                      <td className="muted">{account.currency}</td>
                      <td className={`num ${isNegative(account.balance) ? 'negative' : ''}`}>
                        {formatMoney(account.balance, account.currency, locale)}
                      </td>
                    </tr>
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
                        <td>{account.name}</td>
                        <td className="muted">{account.currency}</td>
                        <td className={`num ${isNegative(account.balance) ? 'negative' : ''}`}>
                          {formatMoney(account.balance, account.currency, locale)}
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
