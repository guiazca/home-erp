import { Alert, Button, ConfirmDialog, DecimalInput, ErrorAlert, SelectField, TextField, UnsavedChangesGuard } from '../../../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, ApiError, type Account, type Me } from '../../../lib/api';
import { formatMoney, isNegative, todayIso } from '../../../lib/format';
import { amountFieldText, amountRule, sameDecimal, toApiDecimal } from '../../../lib/amount';
import { StatusBadge } from '../../../lib/StatusBadge';
import { PersonSelect, personName, usePeople } from '../../../lib/people';
import { canWrite } from '../../../lib/permissions';
import { queryKeys } from '../../../lib/query-keys';
import { catalogText } from '../../../lib/problem-text';

const ACCOUNT_TYPES = ['CHECKING', 'SAVINGS', 'CASH', 'DIGITAL', 'WALLET'] as const;

export function AccountsPage({ me }: { me: Me }) {
  const { t } = useTranslation('accounts');
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);

  const accountsQuery = useQuery<Account[]>({
    queryKey: queryKeys.accounts.all,
    queryFn: () => api.get<Account[]>('/finance/accounts'),
  });
  const { data: accounts, isLoading } = accountsQuery;

  const [name, setName] = useState('');
  const [type, setType] = useState<string>('CHECKING');
  const [currency, setCurrency] = useState(me.preferences?.currency ?? me.household.baseCurrency);
  const [country, setCountry] = useState(me.preferences?.country ?? '');
  const [institutionName, setInstitutionName] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [holderPersonId, setHolder] = useState('');
  const createDirty = name !== '' || institutionName !== '' || openingBalance !== '0' || holderPersonId !== '';

  const create = useMutation({
    mutationFn: () =>
      api.post('/finance/accounts', {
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
      setShowForm(false);
      setName('');
      setInstitutionName('');
      setOpeningBalance('0');
    },
  });

  if (isLoading)
    return (
      <>
        <div className="page-header">
          <h1>{t('title')}</h1>
        </div>
        <div className="empty">{t('loading')}</div>
      </>
    );

  // Cartões alimentação não são contas bancárias: têm a sua própria página.
  const assets = accounts?.filter((a) => a.kind === 'ASSET' && a.type !== 'MEAL_BENEFIT') ?? [];
  const liabilities = accounts?.filter((a) => a.kind === 'LIABILITY') ?? [];

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {canWrite(me) && (
          <Button variant={showForm ? 'secondary' : 'primary'} onClick={() => setShowForm(!showForm)}>
            {showForm ? t('cancel') : t('newAccount')}
          </Button>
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
            <ErrorAlert error={create.error} />

            <div className="form-row">
              <TextField label={t('form.name')} value={name} onChange={setName} required placeholder={t('form.namePlaceholder')} />
              <SelectField label={t('form.type')} value={type} onChange={setType}>
                {ACCOUNT_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {t(`types.${value}`)}
                  </option>
                ))}
              </SelectField>
              <TextField
                label={t('form.institution')}
                value={institutionName}
                onChange={setInstitutionName}
                maxLength={100}
                placeholder={t('form.institutionPlaceholder')}
              />
              <TextField
                label={t('form.currency')}
                value={currency}
                onChange={(v) => setCurrency(v.toUpperCase())}
                maxLength={3}
                required
                pattern="[A-Za-z]{3}"
              />
              <TextField
                label={t('form.country')}
                value={country}
                onChange={(v) => setCountry(v.toUpperCase())}
                maxLength={2}
                placeholder="PT"
              />
              <PersonSelect label={t('form.holder')} value={holderPersonId} onChange={setHolder} />
              <div className="field">
                <label htmlFor="acc-balance">{t('form.openingBalance')}</label>
                <DecimalInput
                  id="acc-balance"
                  value={openingBalance}
                  onChange={setOpeningBalance}
                  rule={amountRule(currency, true)}
                  required
                />
              </div>
            </div>

            <Button type="submit" busy={create.isPending} busyLabel={t('form.creating')}>
              {t('form.create')}
            </Button>
          </form>
        </>
      )}

      {accountsQuery.isError ? (
        <div className="card">
          <ErrorAlert error={accountsQuery.error} />
        </div>
      ) : assets.length === 0 && liabilities.length === 0 ? (
        <div className="card empty">
          <p>{t('empty.title')}</p>
          <p className="small">{t('empty.hint')}</p>
        </div>
      ) : (
        <div className="stack">
          <section className="card">
            <h2>{t('assets.title')}</h2>
            {editing && <AccountEditor key={editing.id} account={editing} onClose={() => setEditing(null)} />}
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t('assets.account')}</th>
                    <th>{t('assets.typeHolder')}</th>
                    <th>{t('assets.institution')}</th>
                    <th>{t('assets.country')}</th>
                    <th>{t('assets.currency')}</th>
                    <th className="num">{t('assets.balance')}</th>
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
              <h2>{t('liabilities.title')}</h2>
              <p className="small muted" style={{ marginTop: 0 }}>
                {t('liabilities.note')}
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>{t('liabilities.account')}</th>
                      <th>{t('liabilities.currency')}</th>
                      <th className="num">{t('liabilities.balance')}</th>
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
  const { t } = useTranslation('accounts');
  const queryClient = useQueryClient();
  const archived = account.status !== 'ACTIVE';
  const people = usePeople();

  const toggle = useMutation({
    mutationFn: () => api.post(`/finance/accounts/${account.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
    },
  });

  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? t('row.reactivateTitle', { name: account.name }) : t('row.archiveTitle', { name: account.name })}
      confirmLabel={archived ? t('row.reactivate') : t('row.archive')}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      <p>{archived ? t('row.reactivateBody') : t('row.archiveBody')}</p>
    </ConfirmDialog>
  );

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {account.name} <StatusBadge status={account.status} />
        {/* Ações junto ao nome: ficam visíveis em ecrãs estreitos, onde a tabela faz scroll. */}
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(account)}>
              {t('row.edit')}
            </Button>{' '}
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? t('row.reactivate') : t('row.archive')}
            </Button>
          </div>
        )}
        {confirmation}
        <div style={{ marginTop: 'var(--space-2)' }}>
          <ErrorAlert error={toggle.error} />
        </div>
      </td>
      <td className="muted">
        {t(`types.${account.type}`, { defaultValue: account.type })}
        <div className="small">{personName(people.data, account.holderPersonId ?? null)}</div>
      </td>
      <td className="muted">{account.institutionName ?? t('row.noInstitution')}</td>
      <td className="muted">{account.country ?? '—'}</td>
      <td className="muted">{account.currency}</td>
      <td className={`num ${isNegative(account.currentBalance ?? account.balance) ? 'negative' : ''}`}>
        <BalanceCell account={account} locale={locale} />
      </td>
    </tr>
  );
}

function AccountEditor({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useTranslation('accounts');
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
      api.patch(`/finance/accounts/${account.id}`, {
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
      void queryClient.invalidateQueries({ queryKey: queryKeys.accounts.all });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all });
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
        <h2 style={{ marginTop: 0 }}>{t('editor.title')}</h2>
        {isConflict && (
          <Alert>
            <strong>{t('editor.conflictTitle')}</strong>{' '}
            {catalogText(problem?.messageCode, problem?.messageParams) ?? t('editor.conflictDefault')}
            <br />
            <Button variant="secondary" style={{ marginTop: 'var(--space-2)' }} onClick={onClose}>
              {t('editor.conflictClose')}
            </Button>
          </Alert>
        )}
        {!isConflict && <ErrorAlert error={save.error} />}
        <div className="form-row">
          <TextField label={t('editor.name')} value={name} onChange={setName} required maxLength={100} />
          <TextField label={t('editor.notes')} value={notes} onChange={setNotes} maxLength={1000} />
          <TextField label={t('editor.institution')} value={institutionName} onChange={setInstitutionName} maxLength={100} />
          <PersonSelect label={t('editor.holder')} value={holderPersonId} onChange={setHolder} />
          {canEditBalance && (
            <div className="field">
              <label htmlFor="ae-balance">{t('editor.openingBalance')}</label>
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
        <p className="small muted">{canEditBalance ? t('editor.hintEditable') : t('editor.hintLocked')}</p>
        <Button type="submit" busy={save.isPending} busyLabel={t('editor.saving')} disabled={!name.trim()}>
          {t('editor.save')}
        </Button>{' '}
        <Button variant="secondary" onClick={onClose}>
          {t('cancel')}
        </Button>
      </form>
    </>
  );
}

/** Today's balance; the projected one is shown only when movements dated after today make them differ. */
function BalanceCell({ account, locale }: { account: Account; locale: string }) {
  const { t } = useTranslation('accounts');
  const current = account.currentBalance ?? account.balance;
  return (
    <>
      {formatMoney(current, account.currency, locale)}
      {!sameDecimal(current, account.balance) && (
        <div className="small muted">{t('row.forecast', { balance: formatMoney(account.balance, account.currency, locale) })}</div>
      )}
    </>
  );
}
