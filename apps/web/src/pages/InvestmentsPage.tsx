import { ConfirmDialog, ErrorAlert, QueryState, StaleDataAlert, UnsavedChangesGuard, useIsDirty } from '../ui';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  api,
  ApiError,
  type InstitutionOption,
  type InvestmentAsset,
  type InvestmentAssetClass,
  type InvestmentPortfolio,
  type Me,
} from '../lib/api';
import { formatDate } from '../lib/format';
import { ASSET_CLASS_LABELS, ASSET_CLASSES, hasFixedIncomeFields, requiresCode } from '../lib/investments';
import { StatusBadge } from '../lib/StatusBadge';
import { PersonSelect } from '../lib/people';
import { canWrite } from '../lib/permissions';

/**
 * Cadastro de carteiras e ativos brasileiros (incremento 1).
 * Só cadastro: não há operações, posições, valores nem cotações.
 */
export function InvestmentsPage({ me }: { me: Me }) {
  return (
    <>
      <div className="page-header">
        <h1>Investimentos</h1>
      </div>
      <p className="small muted" style={{ marginTop: 0 }}>
        Cadastro de carteiras e ativos. Ainda não regista operações, posições nem valores — não há cotações
        nem rentabilidade.
      </p>
      <div className="stack">
        <PortfoliosSection writable={canWrite(me)} />
        <AssetsSection locale={me.household.locale} writable={canWrite(me)} />
      </div>
    </>
  );
}

const problemOf = (e: unknown) => (e instanceof ApiError ? e.problem : null);

function PortfoliosSection({ writable }: { writable: boolean }) {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InvestmentPortfolio | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const portfolioList = useQuery<InvestmentPortfolio[]>({
    queryKey: ['investments', 'portfolios'],
    queryFn: () => api.get<InvestmentPortfolio[]>('/investments/portfolios'),
  });
  const portfolios = portfolioList.data;
  const { data: institutions, error: institutionsError } = useQuery<InstitutionOption[]>({
    queryKey: ['investments', 'institutions'],
    queryFn: () => api.get<InstitutionOption[]>('/investments/institutions'),
  });

  const visible = (portfolios ?? []).filter((p) => showArchived || p.status === 'ACTIVE');
  const hasArchived = (portfolios ?? []).some((p) => p.status === 'ARCHIVED');

  return (
    <section className="card" aria-labelledby="portfolios-title">
      <div className="page-header" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 id="portfolios-title" style={{ margin: 0 }}>Carteiras</h2>
        {writable && (
          <button onClick={() => { setEditing(null); setShowForm(!showForm); }}>{showForm ? 'Cancelar' : 'Nova carteira'}</button>
        )}
      </div>

      <ErrorAlert error={institutionsError} />

      {writable && showForm && !editing && (
        <PortfolioForm institutions={institutions ?? []} onDone={() => { setShowForm(false); void queryClient.invalidateQueries({ queryKey: ['investments', 'portfolios'] }); }} />
      )}
      {writable && editing && (
        <PortfolioForm
          key={editing.id}
          portfolio={editing}
          institutions={institutions ?? []}
          onDone={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: ['investments', 'portfolios'] }); }}
          onCancel={() => setEditing(null)}
        />
      )}

      {hasArchived && (
        <label className="small" style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <input type="checkbox" style={{ width: 'auto', marginRight: 'var(--space-2)' }} checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar arquivadas
        </label>
      )}

      {portfolios && portfolioList.isError && <StaleDataAlert />}
      {!portfolios ? (
        <QueryState query={portfolioList}>{() => null}</QueryState>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p>Ainda não há carteiras.</p>
          <p className="small">Crie uma carteira para cada corretora ou banco onde investe.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Carteira</th><th>Instituição</th><th>Moeda</th></tr>
            </thead>
            <tbody>
              {visible.map((p) => <PortfolioRow key={p.id} portfolio={p} onEdit={setEditing} writable={writable} />)}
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
  const queryClient = useQueryClient();
  const archived = portfolio.status !== 'ACTIVE';
  const toggle = useMutation({
    mutationFn: () => api.post(`/investments/portfolios/${portfolio.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['investments', 'portfolios'] }),
  });
  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={`${archived ? 'Reativar' : 'Arquivar'} a carteira "${portfolio.name}"?`}
      confirmLabel={archived ? 'Reativar' : 'Arquivar'}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      {!archived && <p>O histórico mantém-se e pode reativá-la quando quiser.</p>}
    </ConfirmDialog>
  );
  const problem = problemOf(toggle.error);

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {portfolio.name} <StatusBadge status={portfolio.status} />
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(portfolio)}>Editar</button>{' '}
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? 'Reativar' : 'Arquivar'}
            </button>
          </div>
        )}
        {confirmation}
        {problem && <div className="alert alert--error" role="alert" style={{ marginTop: 'var(--space-2)' }}>{problem.detail ?? problem.title}</div>}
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
  const [name, setName] = useState(portfolio?.name ?? '');
  const [institutionId, setInstitutionId] = useState(portfolio?.institution?.id ?? '');
  const [holder, setHolder] = useState(portfolio?.holderPersonId ?? '');

  const save = useMutation({
    mutationFn: () =>
      portfolio
        ? api.patch(`/investments/portfolios/${portfolio.id}`, {
            name: name.trim(),
            institutionId: institutionId || null,
            ...(holder !== (portfolio.holderPersonId ?? '') ? { holderPersonId: holder || null } : {}),
          })
        : api.post('/investments/portfolios', {
            name: name.trim(),
            ...(institutionId ? { institutionId } : {}),
            ...(holder ? { holderPersonId: holder } : {}),
          }),
    onSuccess: onDone,
  });
  const problem = problemOf(save.error);

  const dirty = useIsDirty([name, institutionId, holder]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
    <form
      className="card"
      style={{ marginBottom: 'var(--space-4)' }}
      onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
    >
      <h3 style={{ marginTop: 0 }}>{portfolio ? 'Editar carteira' : 'Nova carteira'}</h3>
      {problem && <div className="alert alert--error" role="alert">{problem.detail ?? problem.title}</div>}
      <div className="form-row">
        <div className="field">
          <label htmlFor="pf-name">Nome</label>
          <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="Carteira principal" />
        </div>
        <div className="field">
          <label htmlFor="pf-inst">Instituição (opcional)</label>
          <select id="pf-inst" value={institutionId} onChange={(e) => setInstitutionId(e.target.value)}>
            <option value="">Sem instituição</option>
            {institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </div>
        <PersonSelect label="Titular" value={holder} onChange={setHolder} />
      </div>
      <p className="small muted">A moeda é BRL e não se altera. Todos os membros do household veem as carteiras.</p>
      <button type="submit" disabled={save.isPending || !name.trim()}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
      {onCancel && <>{' '}<button type="button" className="secondary" onClick={onCancel}>Cancelar</button></>}
    </form>
    </>
  );
}

function AssetsSection({ locale, writable }: { locale: string; writable: boolean }) {
  const queryClient = useQueryClient();
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<InvestmentAsset | null>(null);
  const [classFilter, setClassFilter] = useState<'' | InvestmentAssetClass>('');
  const [showArchived, setShowArchived] = useState(false);

  const assetList = useQuery<InvestmentAsset[]>({
    queryKey: ['investments', 'assets'],
    queryFn: () => api.get<InvestmentAsset[]>('/investments/assets'),
  });
  const assets = assetList.data;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['investments', 'assets'] });

  const visible = (assets ?? []).filter((a) => (showArchived || a.status === 'ACTIVE') && (!classFilter || a.assetClass === classFilter));
  const hasArchived = (assets ?? []).some((a) => a.status === 'ARCHIVED');

  return (
    <section className="card" aria-labelledby="assets-title">
      <div className="page-header" style={{ marginBottom: 'var(--space-3)' }}>
        <h2 id="assets-title" style={{ margin: 0 }}>Ativos</h2>
        {writable && (
          <button onClick={() => { setEditing(null); setShowForm(!showForm); }}>{showForm ? 'Cancelar' : 'Novo ativo'}</button>
        )}
      </div>

      {writable && showForm && !editing && <AssetForm onDone={() => { setShowForm(false); refresh(); }} />}
      {writable && editing && <AssetForm key={editing.id} asset={editing} onDone={() => { setEditing(null); refresh(); }} onCancel={() => setEditing(null)} />}

      <div className="form-row">
        <div className="field">
          <label htmlFor="as-filter">Classe</label>
          <select id="as-filter" value={classFilter} onChange={(e) => setClassFilter(e.target.value as '' | InvestmentAssetClass)}>
            <option value="">Todas</option>
            {ASSET_CLASSES.map((c) => <option key={c} value={c}>{ASSET_CLASS_LABELS[c]}</option>)}
          </select>
        </div>
      </div>
      {hasArchived && (
        <label className="small" style={{ display: 'flex', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
          <input type="checkbox" style={{ width: 'auto', marginRight: 'var(--space-2)' }} checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Mostrar arquivados
        </label>
      )}

      {assets && assetList.isError && <StaleDataAlert />}
      {!assets ? (
        <QueryState query={assetList}>{() => null}</QueryState>
      ) : visible.length === 0 ? (
        <div className="empty">
          <p>Ainda não há ativos.</p>
          <p className="small">Cadastre ações, FIIs, ETFs, Tesouro Direto, CDB, LCI/LCA ou fundos.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Ativo</th><th>Classe</th><th>Código</th><th>Vencimento</th></tr>
            </thead>
            <tbody>
              {visible.map((a) => <AssetRow key={a.id} asset={a} locale={locale} onEdit={setEditing} writable={writable} />)}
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
  const queryClient = useQueryClient();
  const archived = asset.status !== 'ACTIVE';
  const toggle = useMutation({
    mutationFn: () => api.post(`/investments/assets/${asset.id}/${archived ? 'reactivate' : 'archive'}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['investments', 'assets'] }),
  });
  const [asking, setAsking] = useState(false);
  const onToggle = () => setAsking(true);
  const confirmation = asking && (
    <ConfirmDialog
      title={`${archived ? 'Reativar' : 'Arquivar'} o ativo "${asset.name}"?`}
      confirmLabel={archived ? 'Reativar' : 'Arquivar'}
      onCancel={() => setAsking(false)}
      onConfirm={() => {
        setAsking(false);
        toggle.mutate();
      }}
    >
      {!archived && <p>O histórico mantém-se e pode reativá-lo quando quiser.</p>}
    </ConfirmDialog>
  );
  const problem = problemOf(toggle.error);

  return (
    <tr className={archived ? 'row--archived' : undefined}>
      <td>
        {asset.name} <StatusBadge status={asset.status} masculine />
        {(asset.indexer || asset.rateNote) && (
          <div className="small muted">{[asset.indexer, asset.rateNote].filter(Boolean).join(' · ')}</div>
        )}
        {writable && (
          <div style={{ marginTop: 'var(--space-2)', whiteSpace: 'nowrap' }}>
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={() => onEdit(asset)}>Editar</button>{' '}
            <button className="secondary" style={{ padding: '2px 8px' }} onClick={onToggle} disabled={toggle.isPending}>
              {archived ? 'Reativar' : 'Arquivar'}
            </button>
          </div>
        )}
        {confirmation}
        {problem && <div className="alert alert--error" role="alert" style={{ marginTop: 'var(--space-2)' }}>{problem.detail ?? problem.title}</div>}
      </td>
      <td className="muted">{ASSET_CLASS_LABELS[asset.assetClass]}</td>
      <td className="muted">{asset.code ?? '—'}</td>
      <td className="muted">{asset.maturityDate ? formatDate(asset.maturityDate.slice(0, 10), locale) : '—'}</td>
    </tr>
  );
}

function AssetForm({ asset, onDone, onCancel }: { asset?: InvestmentAsset; onDone: () => void; onCancel?: () => void }) {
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
        return api.patch(`/investments/assets/${asset.id}`, {
          name: name.trim(),
          ...(fixedIncome
            ? { issuer: issuer.trim() || null, maturityDate: maturityDate || null, indexer: indexer.trim() || null, rateNote: rateNote.trim() || null }
            : {}),
        });
      }
      return api.post('/investments/assets', {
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
  const problem = problemOf(save.error);

  const dirty = useIsDirty([assetClass, code, name, issuer, maturityDate, indexer, rateNote]);
  return (
    <>
      <UnsavedChangesGuard dirty={dirty} />
    <form className="card" style={{ marginBottom: 'var(--space-4)' }} onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h3 style={{ marginTop: 0 }}>{asset ? 'Editar ativo' : 'Novo ativo'}</h3>
      {problem && <div className="alert alert--error" role="alert">{problem.detail ?? problem.title}</div>}
      <div className="form-row">
        <div className="field">
          <label htmlFor="as-class">Classe</label>
          <select id="as-class" value={assetClass} onChange={(e) => setAssetClass(e.target.value as InvestmentAssetClass)} disabled={Boolean(asset)}>
            {ASSET_CLASSES.map((c) => <option key={c} value={c}>{ASSET_CLASS_LABELS[c]}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="as-code">Código{requiresCode(assetClass) ? ' (ticker)' : ' (opcional)'}</label>
          <input
            id="as-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required={requiresCode(assetClass)}
            disabled={Boolean(asset)}
            maxLength={40}
            placeholder={requiresCode(assetClass) ? 'PETR4' : ''}
          />
        </div>
        <div className="field">
          <label htmlFor="as-name">Nome</label>
          <input id="as-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
        </div>
      </div>
      {fixedIncome && (
        <div className="form-row">
          <div className="field">
            <label htmlFor="as-issuer">Emissor</label>
            <input id="as-issuer" value={issuer} onChange={(e) => setIssuer(e.target.value)} maxLength={120} />
          </div>
          <div className="field">
            <label htmlFor="as-maturity">Vencimento</label>
            <input id="as-maturity" type="date" value={maturityDate} onChange={(e) => setMaturityDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="as-indexer">Indexador (texto)</label>
            <input id="as-indexer" value={indexer} onChange={(e) => setIndexer(e.target.value)} maxLength={60} placeholder="CDI, IPCA…" />
          </div>
          <div className="field">
            <label htmlFor="as-rate">Nota sobre a taxa (texto)</label>
            <input id="as-rate" value={rateNote} onChange={(e) => setRateNote(e.target.value)} maxLength={200} placeholder="102% do CDI" />
          </div>
        </div>
      )}
      <p className="small muted">
        A classe, o código e a moeda (BRL) não se alteram depois de criado. O indexador e a taxa são só descrição:
        nada é calculado.
      </p>
      <button type="submit" disabled={save.isPending || !name.trim()}>{save.isPending ? 'A guardar…' : 'Guardar'}</button>
      {onCancel && <>{' '}<button type="button" className="secondary" onClick={onCancel}>Cancelar</button></>}
    </form>
    </>
  );
}
