import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type CategorizationRule, type Category, type Me } from '../lib/api';
import { ConfirmDialog, ErrorAlert, QueryState, UnsavedChangesGuard, useIsDirty } from '../ui';
import { canWrite } from '../lib/permissions';

const MATCH_LABELS: Record<CategorizationRule['matchType'], string> = {
  CONTAINS: 'contém',
  STARTS_WITH: 'começa por',
  EQUALS: 'é igual a',
};

/**
 * Regras de categorização. Sugerem a categoria na importação de extratos; nunca
 * alteram transações já existentes. A ordem (prioridade) decide: ganha a
 * primeira regra que corresponde.
 */
export function RulesPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const writable = canWrite(me);
  const ruleList = useQuery<CategorizationRule[]>({
    queryKey: ['rules'],
    queryFn: () => api.get<CategorizationRule[]>('/categorization/rules'),
  });
  const rules = ruleList.data;
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: ['categories'],
    queryFn: () => api.get<Category[]>('/categories/flat'),
  });

  const [pattern, setPattern] = useState('');
  const [matchType, setMatchType] = useState<CategorizationRule['matchType']>('CONTAINS');
  const [categoryId, setCategoryId] = useState('');

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['rules'] });
  const create = useMutation({
    mutationFn: () => api.post('/categorization/rules', { pattern, matchType, categoryId }),
    onSuccess: () => {
      setPattern('');
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (r: CategorizationRule) => api.patch(`/categorization/rules/${r.id}`, { isActive: !r.isActive }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (r: CategorizationRule) => api.del(`/categorization/rules/${r.id}`),
    onSuccess: refresh,
  });

  const [deleting, setDeleting] = useState<CategorizationRule | null>(null);

  const failure = [create.error, toggle.error, remove.error].find((e): e is ApiError => e instanceof ApiError);
  const leaf = (categories ?? []).filter((c) => c.parentId);

  const dirty = useIsDirty([pattern, matchType, categoryId]);
  return (
    <>
      <div className="page-header">
        <h1>Regras de categorização</h1>
      </div>
      <p className="muted small" style={{ marginTop: 0 }}>
        Sugerem a categoria quando importa um extrato. Não alteram movimentos já registados.
      </p>
      <ErrorAlert error={categoriesError} />
      {failure && (
        <div className="alert alert--error" role="alert">
          {failure.problem.detail ?? failure.problem.title}
        </div>
      )}

      {writable && (
        <>
          <UnsavedChangesGuard dirty={dirty} />
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
      >
        <div className="form-row">
          <div className="field">
            <label htmlFor="rule-type">Quando a descrição</label>
            <select id="rule-type" value={matchType} onChange={(e) => setMatchType(e.target.value as CategorizationRule['matchType'])}>
              {Object.entries(MATCH_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="rule-pattern">Texto</label>
            <input id="rule-pattern" value={pattern} minLength={3} required onChange={(e) => setPattern(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="rule-category">Categoria</label>
            <select id="rule-category" value={categoryId} required onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Escolher…</option>
              {leaf.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path}
                </option>
              ))}
            </select>
          </div>
        </div>
        <button type="submit" disabled={create.isPending}>
          {create.isPending ? 'A criar…' : 'Criar regra'}
        </button>
      </form>
        </>
      )}

      {!rules ? (
        <QueryState query={ruleList}>{() => null}</QueryState>
      ) : rules.length === 0 ? (
        <div className="card empty" style={{ marginTop: 'var(--space-4)' }}>
          <p>Ainda não há regras.</p>
          <p className="small">Corrija a categoria de um movimento em «Transações» e o sistema propõe uma regra.</p>
        </div>
      ) : (
        <div className="card table-wrap" style={{ marginTop: 'var(--space-4)' }}>
          <table>
            <thead>
              <tr>
                <th>Regra</th>
                <th>Categoria</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td>
                    {MATCH_LABELS[r.matchType]} <strong>«{r.pattern}»</strong>
                  </td>
                  <td>{r.category.path}</td>
                  <td>
                    <span className={`badge ${r.isActive ? 'badge--positive' : 'badge--neutral'}`}>
                      {r.isActive ? 'Ativa' : 'Desativada'}
                    </span>
                  </td>
                  <td className="num">
                    {writable && (
                      <>
                        <button className="secondary" onClick={() => toggle.mutate(r)}>
                          {r.isActive ? 'Desativar' : 'Ativar'}
                        </button>{' '}
                        <button className="secondary" aria-label={`Apagar a regra «${r.pattern}»`} onClick={() => setDeleting(r)}>
                          Apagar
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deleting && (
        <ConfirmDialog
          title={`Apagar a regra «${deleting.pattern}»?`}
          confirmLabel="Apagar regra"
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const rule = deleting;
            setDeleting(null);
            remove.mutate(rule);
          }}
        >
          <p>As transações já registadas não são alteradas.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
