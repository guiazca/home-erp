import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { API_BASE, api, type Me } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { queryKeys } from '../../../lib/query-keys';
import { canWrite } from '../../../lib/permissions';
import { matchesSearch, nearestWarranty, type WarrantyList, type WarrantyProductView } from '../../../lib/warranties';
import { Button, ConfirmDialog, ErrorAlert, TextField } from '../../../ui';
import { WarrantyForm } from './WarrantyForm';

/** Tudo numa tabela, com a garantia que acaba primeiro no topo. Sem lista de «próximos 60 dias». */
export function WarrantiesPage({ me }: { me: Me }) {
  const { t } = useTranslation('warranties');
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [removing, setRemoving] = useState<WarrantyProductView | null>(null);
  const [error, setError] = useState<unknown>(null);

  const list = useQuery<WarrantyList>({
    queryKey: queryKeys.warranties.list(),
    queryFn: () => api.get<WarrantyList>('/finance/warranties'),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.warranties.all });

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/finance/warranties/products/${id}`),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
    onError: (caught) => setError(caught),
  });

  async function attachInvoice(product: WarrantyProductView, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    const response = await fetch(`${API_BASE}/finance/warranties/products/${product.id}/invoice`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': file.type, 'X-File-Name': encodeURIComponent(file.name) },
      body: file,
    });
    if (!response.ok) {
      setError(await response.json().catch(() => ({ status: response.status })));
      return;
    }
    await refresh();
  }

  if (list.isLoading) return <div className="empty">{t('loading')}</div>;
  if (list.isError) return <ErrorAlert error={list.error} />;

  const products = (list.data?.products ?? []).filter((p) => matchesSearch(p, query));
  const today = list.data?.today ?? '';

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {writable && (
          <Button variant={creating ? 'secondary' : 'primary'} onClick={() => setCreating(!creating)} aria-expanded={creating}>
            {t('newProduct')}
          </Button>
        )}
      </div>

      {creating && writable && (
        <WarrantyForm
          onSaved={() => {
            setCreating(false);
            void refresh();
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      <TextField label={t('search')} value={query} onChange={setQuery} />
      <ErrorAlert error={error} />

      {(list.data?.products.length ?? 0) === 0 ? (
        <div className="empty">
          <p>{t('empty')}</p>
          <p>{t('emptyHint')}</p>
        </div>
      ) : products.length === 0 ? (
        <div className="empty">{t('noMatches')}</div>
      ) : (
        <table className="data-table warranty-table">
          <caption className="visually-hidden">{t('title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('table.product')}</th>
              <th scope="col">{t('table.store')}</th>
              <th scope="col">{t('table.kind')}</th>
              <th scope="col">{t('table.ends')}</th>
              <th scope="col">{t('table.status')}</th>
              <th scope="col">{t('table.invoice')}</th>
              {writable && <th scope="col">{t('table.actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {products.map((product) => {
              const warranty = nearestWarranty(product);
              return (
                <tr key={product.id}>
                  <td>
                    {product.name}
                    {product.brand ? <span className="muted"> · {product.brand}</span> : null}
                    {product.expense ? (
                      <div className="muted">{t('table.fromExpense', { description: product.expense.description })}</div>
                    ) : null}
                  </td>
                  <td>{product.storeName ?? '—'}</td>
                  <td>{warranty ? t(`kind.${warranty.kind}`) : t('table.noWarranty')}</td>
                  <td>{warranty ? formatDate(warranty.endDate) : '—'}</td>
                  <td>{warranty ? t(`status.${warranty.status}`) : '—'}</td>
                  <td>
                    {product.hasInvoice ? (
                      <a href={`${API_BASE}/finance/warranties/products/${product.id}/invoice`} download>
                        {t('table.download')}
                      </a>
                    ) : (
                      <span className="muted">{t('table.noInvoice')}</span>
                    )}
                    {writable && (
                      <label className="button button--secondary">
                        {product.hasInvoice ? t('table.replaceInvoice') : t('table.attachInvoice')}
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg"
                          className="visually-hidden"
                          aria-label={t('table.invoiceFileFor', { name: product.name })}
                          onChange={(event) => void attachInvoice(product, event)}
                        />
                      </label>
                    )}
                  </td>
                  {writable && (
                    <td>
                      <Button variant="danger" onClick={() => setRemoving(product)}>
                        {t('table.remove')}
                      </Button>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="muted">{t('asOf', { date: formatDate(today) })}</p>

      {removing && (
        <ConfirmDialog
          title={t('remove.title', { name: removing.name })}
          confirmLabel={t('remove.confirm')}
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
          onCancel={() => setRemoving(null)}
        >
          <p>{t('remove.body')}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
