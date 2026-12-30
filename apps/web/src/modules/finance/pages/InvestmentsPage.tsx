import {
  Button,
  ConfirmDialog,
  ErrorAlert,
  Loading,
  QueryState,
  SelectField,
  StaleDataAlert,
  TextField,
  UnsavedChangesGuard,
  useFocusOnOpen,
  useIsDirty,
} from '../../../ui';
import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  api,
  type InstitutionOption,
  type InvestmentAsset,
  type InvestmentAssetClass,
  type InvestmentPortfolio,
  type Me,
} from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { ASSET_CLASSES, hasFixedIncomeFields, requiresCode } from '../../../lib/investments';
import { StatusBadge } from '../../../lib/StatusBadge';
import { PersonSelect } from '../../../lib/people';
import { canWrite } from '../../../lib/permissions';
import { queryKeys } from '../../../lib/query-keys';

/**
 * Cadastro de carteiras e ativos brasileiros (incremento 1).
 * Só cadastro: não há operações, posições, valores nem cotações.
 */
export function InvestmentsPage({ me }: { me: Me }) {
  const { t } = useTranslation('investments');
  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('intro')}
      </p>
      <div className="stack">
        <PortfoliosSection writable={canWrite(me)} />
        <AssetsSection locale={me.household.locale} writable={canWrite(me)} />
      </div>
    </>
  );
}

function PortfoliosSection({ writable }: { writable: boolean }) {
  const { t } = useTranslation('investments');
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InvestmentPortfolio | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const portfolioList = useQuery<InvestmentPortfolio[]>({
    queryKey: queryKeys.investments.portfolios(),
    queryFn: () => api.get<InvestmentPortfolio[]>('/finance/investments/portfolios'),
  });
  const portfolios = portfolioList.data;
  const { data: institutions, error: institutionsError } = useQuery<InstitutionOption[]>({
    queryKey: queryKeys.investments.institutions(),
    queryFn: () => api.get<InstitutionOption[]>('/finance/investments/institutions'),
  });

  const visible = (portfolios ?? []).filter((p) => showArchived || p.status === 'ACTIVE');
  // Nothing visible while there are portfolios means they are all archived: say that, not that there are none.
  const portfolioEmpty = !showArchived && (portfolios ?? []).length > 0 ? 'onlyArchived' : 'empty';
  const hasArchived = (portfolios ?? []).some((p) => p.status === 'ARCHIVED');

  return (
    <section className="card" aria-labelledby="portfolios-title">
      <div className="page-header" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 id="portfolios-title" style={{ margin: 0 }}>
          {t('portfolios.title')}
        </h2>
        {writable && (
          <Button
            variant={showForm ? 'secondary' : 'primary'}
            onClick={() => {
              setEditing(null);
              setShowForm(!showForm);
            }}
          >
            {showForm ? t('cancel') : t('portfolios.newPortfolio')}
          </Button>
        )}
      </div>

      <ErrorAlert error={institutionsError} />
      {/* The form needs the list of institutions: it waits for it instead of offering an empty choice. */}
      {writable && (showForm || editing) && !institutions && !institutionsError && <Loading />}

      {writable && showForm && !editing && institutions && (
        <PortfolioForm
          institutions={institutions ?? []}
          onDone={() => {
            setShowForm(false);
            void queryClient.invalidateQueries({ queryKey: queryKeys.investments.portfolios() });
          }}
        />
      )}
      {writable && editing && institutions && (
        <PortfolioForm
          key={editing.id}
          portfolio={editing}
          institutions={institutions ?? []}
          onDone={() => {
            setEditing(null);
            void queryClient.invalidateQueries({ queryKey: queryKeys.investments.portfolios() });
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      {hasArchived && (
        <label className="small" style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <input
            type="checkbox"
            style={{ width: 'auto', marginRight: 'var(--space-2)' }}
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />{' '}
          {t('portfolios.showArchived')}
        </label>
      )}

      {portfolios && portfolioList.isError && <StaleDataAlert />}
      {!portfolios ? (
        <QueryState query={portfolioList}>{() => null}</QueryState>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p>{t(`portfolios.${portfolioEmpty}Title`)}</p>
          <p className="small">{t(`portfolios.${portfolioEmpty}Hint`)}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('portfolios.columns.portfolio')}</th>
                <th>{t('portfolios.columns.institution')}</th>
                <th>{t('portfolios.columns.currency')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <PortfolioRow key={p.id} portfolio={p} onEdit={setEditing} writable={writable} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PortfolioRow({
  portfolio,
  onEdit,
  writable,
}: {
  portfolio: InvestmentPortfolio;
  onEdit: (p: InvestmentPortfolio) => void;
  writable: boolean;
}) {
  const { t } = useTranslation('investments');
  const queryClient = useQueryClient();
  const archived = portfolio.status !== 'ACTIVE';
  const toggle = useMutation({
    mutationFn: () => api.post(`/finance/investments/portfolios/${portfolio.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.investments.portfolios() }),
  });
  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? t('portfolios.reactivateTitle', { name: portfolio.name }) : t('portfolios.archiveTitle', { name: portfolio.name })}
      confirmLabel={archived ? t('portfolios.reactivate') : t('portfolios.archive')}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      {!archived && <p>{t('portfolios.archiveBody')}</p>}
    </ConfirmDialog>
  );

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {portfolio.name} <StatusBadge status={portfolio.status} />
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(portfolio)}>
              {t('portfolios.edit')}
            </Button>{' '}
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? t('portfolios.reactivate') : t('portfolios.archive')}
            </Button>
          </div>
        )}
        {confirmation}
        {toggle.isError && (
          <div style={{ marginTop: 'var(--space-2)' }}>
            <ErrorAlert error={toggle.error} />
          </div>
        )}
      </td>
      <td className="muted">{portfolio.institution?.name ?? '—'}</td>
      <td className="muted">{portfolio.currency}</td>
    </tr>
  );
}

function PortfolioForm({
  portfolio,
  institutions,
  onDone,
  onCancel,
}: {
  portfolio?: InvestmentPortfolio;
  institutions: InstitutionOption[];
  onDone: () => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation('investments');
  const [name, setName] = useState(portfolio?.name ?? '');
  const [institutionId, setInstitutionId] = useState(portfolio?.institution?.id ?? '');
  const [holder, setHolder] = useState(portfolio?.holderPersonId ?? '');

  const save = useMutation({
    mutationFn: () =>
      portfolio
        ? api.patch(`/finance/investments/portfolios/${portfolio.id}`, {
            name: name.trim(),
            institutionId: institutionId || null,
            ...(holder !== (portfolio.holderPersonId ?? '') ? { holderPersonId: holder || null } : {}),
          })
        : api.post('/finance/investments/portfolios', {
            name: name.trim(),
            ...(institutionId ? { institutionId } : {}),
            ...(holder ? { holderPersonId: holder } : {}),
          }),
    onSuccess: onDone,
  });

  const dirty = useIsDirty([name, institutionId, holder]);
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
        <h3 ref={heading} tabIndex={-1} style={{ marginTop: 0 }}>
          {portfolio ? t('portfolios.form.editTitle') : t('portfolios.form.createTitle')}
        </h3>
        <ErrorAlert error={save.error} />
        <div className="form-row">
          <TextField
            label={t('portfolios.form.name')}
            value={name}
            onChange={setName}
            required
            maxLength={80}
            placeholder={t('portfolios.form.namePlaceholder')}
          />
          <SelectField label={t('portfolios.form.institution')} value={institutionId} onChange={setInstitutionId}>
            <option value="">{t('portfolios.form.noInstitution')}</option>
            {institutions.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </SelectField>
          <PersonSelect label={t('portfolios.form.holder')} value={holder} onChange={setHolder} />
        </div>
        <p className="small muted">{t('portfolios.form.note')}</p>
        <Button type="submit" disabled={!name.trim()} busy={save.isPending} busyLabel={t('saving')}>
          {t('save')}
        </Button>
        {onCancel && (
          <>
            {' '}
            <Button variant="secondary" onClick={onCancel}>
              {t('cancel')}
            </Button>
          </>
        )}
      </form>
    </>
  );
}

function AssetsSection({ locale, writable }: { locale: string; writable: boolean }) {
  const { t } = useTranslation('investments');
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InvestmentAsset | null>(null);
  const [classFilter, setClassFilter] = useState<'' | InvestmentAssetClass>('');
  const [showArchived, setShowArchived] = useState(false);

  const assetList = useQuery<InvestmentAsset[]>({
    queryKey: queryKeys.investments.assets(),
    queryFn: () => api.get<InvestmentAsset[]>('/finance/investments/assets'),
  });
  const assets = assetList.data;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.investments.assets() });

  const visible = (assets ?? []).filter((a) => (showArchived || a.status === 'ACTIVE') && (!classFilter || a.assetClass === classFilter));
  const assetsCount = (assets ?? []).length;
  const assetEmpty =
    !showArchived && assetsCount > 0 && (assets ?? []).every((a) => a.status !== 'ACTIVE')
      ? 'onlyArchived'
      : classFilter && assetsCount > 0
        ? 'noneInClass'
        : 'empty';
  const hasArchived = (assets ?? []).some((a) => a.status === 'ARCHIVED');

  return (
    <section className="card" aria-labelledby="assets-title">
      <div className="page-header" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 id="assets-title" style={{ margin: 0 }}>
          {t('assets.title')}
        </h2>
        {writable && (
          <Button
            variant={showForm ? 'secondary' : 'primary'}
            onClick={() => {
              setEditing(null);
              setShowForm(!showForm);
            }}
          >
            {showForm ? t('cancel') : t('assets.newAsset')}
          </Button>
        )}
      </div>

      {writable && showForm && !editing && (
        <AssetForm
          onDone={() => {
            setShowForm(false);
            refresh();
          }}
        />
      )}
      {writable && editing && (
        <AssetForm
          key={editing.id}
          asset={editing}
          onDone={() => {
            setEditing(null);
            refresh();
          }}
          onCancel={() => setEditing(null)}
        />
      )}

      <div className="form-row">
        <SelectField label={t('assets.classFilter')} value={classFilter} onChange={(v) => setClassFilter(v as '' | InvestmentAssetClass)}>
          <option value="">{t('assets.allClasses')}</option>
          {ASSET_CLASSES.map((c) => (
            <option key={c} value={c}>
              {t(`classes.${c}`)}
            </option>
          ))}
        </SelectField>
      </div>
      {hasArchived && (
        <label className="small" style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <input
            type="checkbox"
            style={{ width: 'auto', marginRight: 'var(--space-2)' }}
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />{' '}
          {t('assets.showArchived')}
        </label>
      )}

      {assets && assetList.isError && <StaleDataAlert />}
      {!assets ? (
        <QueryState query={assetList}>{() => null}</QueryState>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p>{t(`assets.${assetEmpty}Title`)}</p>
          <p className="small">{t(`assets.${assetEmpty}Hint`)}</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('assets.columns.asset')}</th>
                <th>{t('assets.columns.class')}</th>
                <th>{t('assets.columns.code')}</th>
                <th>{t('assets.columns.maturity')}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((a) => (
                <AssetRow key={a.id} asset={a} locale={locale} onEdit={setEditing} writable={writable} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AssetRow({
  asset,
  locale,
  onEdit,
  writable,
}: {
  asset: InvestmentAsset;
  locale: string;
  onEdit: (a: InvestmentAsset) => void;
  writable: boolean;
}) {
  const { t } = useTranslation('investments');
  const queryClient = useQueryClient();
  const archived = asset.status !== 'ACTIVE';
  const toggle = useMutation({
    mutationFn: () => api.post(`/finance/investments/assets/${asset.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: queryKeys.investments.assets() }),
  });
  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={archived ? t('assets.reactivateTitle', { name: asset.name }) : t('assets.archiveTitle', { name: asset.name })}
      confirmLabel={archived ? t('assets.reactivate') : t('assets.archive')}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      {!archived && <p>{t('assets.archiveBody')}</p>}
    </ConfirmDialog>
  );

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {asset.name} <StatusBadge status={asset.status} masculine />
        {(asset.indexer || asset.rateNote) && (
          <div className="small muted">{[asset.indexer, asset.rateNote].filter(Boolean).join(' · ')}</div>
        )}
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(asset)}>
              {t('assets.edit')}
            </Button>{' '}
            <Button variant="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? t('assets.reactivate') : t('assets.archive')}
            </Button>
          </div>
        )}
        {confirmation}
        {toggle.isError && (
          <div style={{ marginTop: 'var(--space-2)' }}>
            <ErrorAlert error={toggle.error} />
          </div>
        )}
      </td>
      <td className="muted">{t(`classes.${asset.assetClass}`)}</td>
      <td className="muted">{asset.code ?? '—'}</td>
      <td className="muted">{asset.maturityDate ? formatDate(asset.maturityDate.slice(0, 10), locale) : '—'}</td>
    </tr>
  );
}

function AssetForm({ asset, onDone, onCancel }: { asset?: InvestmentAsset; onDone: () => void; onCancel?: () => void }) {
  const { t } = useTranslation('investments');
  const [assetClass, setAssetClass] = useState<InvestmentAssetClass>(asset?.assetClass ?? 'ACAO');
  const [code, setCode] = useState(asset?.code ?? '');
  const [name, setName] = useState(asset?.name ?? '');
  const [issuer, setIssuer] = useState(asset?.issuer ?? '');
  const [maturityDate, setMaturityDate] = useState(asset?.maturityDate?.slice(0, 10) ?? '');
  const [indexer, setIndexer] = useState(asset?.indexer ?? '');
  const [rateNote, setRateNote] = useState(asset?.rateNote ?? '');

  const fixedIncome = hasFixedIncomeFields(assetClass);

  const save = useMutation({
    mutationFn: () => {
      if (asset) {
        // Editar: só campos descritivos; null limpa o campo.
        return api.patch(`/finance/investments/assets/${asset.id}`, {
          name: name.trim(),
          ...(fixedIncome
            ? {
                issuer: issuer.trim() || null,
                maturityDate: maturityDate || null,
                indexer: indexer.trim() || null,
                rateNote: rateNote.trim() || null,
              }
            : {}),
        });
      }
      return api.post('/finance/investments/assets', {
        assetClass,
        name: name.trim(),
        ...(code.trim() ? { code: code.trim() } : {}),
        ...(fixedIncome
          ? {
              ...(issuer.trim() ? { issuer: issuer.trim() } : {}),
              ...(maturityDate ? { maturityDate } : {}),
              ...(indexer.trim() ? { indexer: indexer.trim() } : {}),
              ...(rateNote.trim() ? { rateNote: rateNote.trim() } : {}),
            }
          : {}),
      });
    },
    onSuccess: onDone,
  });

  const dirty = useIsDirty([assetClass, code, name, issuer, maturityDate, indexer, rateNote]);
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
        <h3 ref={heading} tabIndex={-1} style={{ marginTop: 0 }}>
          {asset ? t('assets.form.editTitle') : t('assets.form.createTitle')}
        </h3>
        <ErrorAlert error={save.error} />
        <div className="form-row">
          <SelectField
            label={t('assets.form.class')}
            value={assetClass}
            onChange={(v) => setAssetClass(v as InvestmentAssetClass)}
            disabled={Boolean(asset)}
          >
            {ASSET_CLASSES.map((c) => (
              <option key={c} value={c}>
                {t(`classes.${c}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={requiresCode(assetClass) ? t('assets.form.codeTicker') : t('assets.form.codeOptional')}
            value={code}
            onChange={setCode}
            required={requiresCode(assetClass)}
            disabled={Boolean(asset)}
            maxLength={40}
            placeholder={requiresCode(assetClass) ? t('assets.form.codePlaceholder') : ''}
          />
          <TextField label={t('assets.form.name')} value={name} onChange={setName} required maxLength={120} />
        </div>
        {fixedIncome && (
          <div className="form-row">
            <TextField label={t('assets.form.issuer')} value={issuer} onChange={setIssuer} maxLength={120} />
            <TextField label={t('assets.form.maturity')} type="date" value={maturityDate} onChange={setMaturityDate} />
            <TextField
              label={t('assets.form.indexer')}
              value={indexer}
              onChange={setIndexer}
              maxLength={60}
              placeholder={t('assets.form.indexerPlaceholder')}
            />
            <TextField
              label={t('assets.form.rateNote')}
              value={rateNote}
              onChange={setRateNote}
              maxLength={200}
              placeholder={t('assets.form.rateNotePlaceholder')}
            />
          </div>
        )}
        <p className="small muted">{t('assets.form.note')}</p>
        <Button type="submit" disabled={!name.trim()} busy={save.isPending} busyLabel={t('saving')}>
          {t('save')}
        </Button>
        {onCancel && (
          <>
            {' '}
            <Button variant="secondary" onClick={onCancel}>
              {t('cancel')}
            </Button>
          </>
        )}
      </form>
    </>
  );
}
