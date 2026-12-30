import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api, type CategorizationRule, type Category, type Me } from '../../../lib/api';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorAlert,
  QueryState,
  SelectField,
  TextField,
  UnsavedChangesGuard,
  useIsDirty,
} from '../../../ui';
import { canWrite } from '../../../lib/permissions';
import { queryKeys } from '../../../lib/query-keys';

const MATCH_KEYS: Record<CategorizationRule['matchType'], string> = {
  CONTAINS: 'match.contains',
  STARTS_WITH: 'match.startsWith',
  EQUALS: 'match.equals',
};

/**
 * Regras de categorização. Sugerem a categoria na importação de extratos; nunca
 * alteram transações já existentes. A ordem (prioridade) decide: ganha a
 * primeira regra que corresponde.
 */
export function RulesPage({ me }: { me: Me }) {
  const { t } = useTranslation('rules');
  const queryClient = useQueryClient();
  const writable = canWrite(me);
  const ruleList = useQuery<CategorizationRule[]>({
    queryKey: queryKeys.rules.all,
    queryFn: () => api.get<CategorizationRule[]>('/finance/categorization/rules'),
  });
  const rules = ruleList.data;
  const { data: categories, error: categoriesError } = useQuery<Category[]>({
    queryKey: queryKeys.categories.all,
    queryFn: () => api.get<Category[]>('/finance/categories/flat'),
  });

  const [pattern, setPattern] = useState('');
  const [matchType, setMatchType] = useState<CategorizationRule['matchType']>('CONTAINS');
  const [categoryId, setCategoryId] = useState('');

  const refresh = () => void queryClient.invalidateQueries({ queryKey: queryKeys.rules.all });
  const create = useMutation({
    mutationFn: () => api.post('/finance/categorization/rules', { pattern, matchType, categoryId }),
    onSuccess: () => {
      // Back to the saved baseline: a reset form has nothing unsaved left (WEB-08-09).
      setPattern('');
      setMatchType('CONTAINS');
      setCategoryId('');
      refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (r: CategorizationRule) => api.patch(`/finance/categorization/rules/${r.id}`, { isActive: !r.isActive }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (r: CategorizationRule) => api.del(`/finance/categorization/rules/${r.id}`),
    onSuccess: refresh,
  });

  const [deleting, setDeleting] = useState<CategorizationRule | null>(null);

  const leaf = (categories ?? []).filter((c) => c.parentId);

  const dirty = useIsDirty([pattern, matchType, categoryId]);
  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
      </div>
      <p className="muted small flush">{t('intro')}</p>
      <ErrorAlert error={categoriesError} />
      <ErrorAlert error={create.error} />
      <ErrorAlert error={toggle.error} />
      <ErrorAlert error={remove.error} />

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
              <SelectField
                label={t('form.whenDescription')}
                value={matchType}
                onChange={(v) => setMatchType(v as CategorizationRule['matchType'])}
              >
                {(Object.keys(MATCH_KEYS) as CategorizationRule['matchType'][]).map((v) => (
                  <option key={v} value={v}>
                    {t(MATCH_KEYS[v])}
                  </option>
                ))}
              </SelectField>
              <TextField label={t('form.text')} value={pattern} minLength={3} required onChange={setPattern} />
              <SelectField label={t('form.category')} value={categoryId} required onChange={setCategoryId}>
                <option value="">{t('form.choose')}</option>
                {leaf.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.path}
                  </option>
                ))}
              </SelectField>
            </div>
            <Button type="submit" busy={create.isPending} busyLabel={t('form.submitting')}>
              {t('form.submit')}
            </Button>
          </form>
        </>
      )}

      {!rules ? (
        <QueryState query={ruleList}>{() => null}</QueryState>
      ) : rules.length === 0 ? (
        <EmptyState title={t('empty.title')}>{t('empty.hint')}</EmptyState>
      ) : (
        <div className="card table-wrap section-gap-sm">
          <table>
            <thead>
              <tr>
                <th>{t('table.rule')}</th>
                <th>{t('table.category')}</th>
                <th>{t('table.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td>
                    {t(MATCH_KEYS[r.matchType])} <strong>«{r.pattern}»</strong>
                  </td>
                  <td>{r.category.path}</td>
                  <td>
                    <Badge tone={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? t('table.active') : t('table.inactive')}</Badge>
                  </td>
                  <td className="num">
                    {writable && (
                      <>
                        <Button variant="secondary" disabled={toggle.isPending} onClick={() => toggle.mutate(r)}>
                          {r.isActive ? t('table.disable') : t('table.enable')}
                        </Button>{' '}
                        <Button
                          variant="secondary"
                          aria-label={t('table.deleteLabel', { pattern: r.pattern })}
                          onClick={() => setDeleting(r)}
                          disabled={remove.isPending}
                        >
                          {t('table.delete')}
                        </Button>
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
          title={t('confirmDelete.title', { pattern: deleting.pattern })}
          confirmLabel={t('confirmDelete.confirm')}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const rule = deleting;
            setDeleting(null);
            remove.mutate(rule);
          }}
        >
          <p>{t('confirmDelete.body')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
