import { useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { API_BASE, api, type Me } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import { queryKeys } from '../../../lib/query-keys';
import { canWrite } from '../../../lib/permissions';
import {
  matchesSearch,
  nearestWarranty,
  INVOICE_TYPES,
  uploadWarrantyInvoice,
  type WarrantyList,
  type WarrantyProductView,
} from '../../../lib/warranties';
import { Button, ConfirmDialog, DataTable, ErrorAlert, Loading, StaleDataAlert, TextField } from '../../../ui';
import { ProductWarranties } from './ProductWarranties';
import { WarrantyForm } from './WarrantyForm';

/** Tudo numa tabela, com a garantia que acaba primeiro no topo. Sem lista de «próximos 60 dias». */
export function WarrantiesPage({ me }: { me: Me }) {
  const { t } = useTranslation('warranties');
  const writable = canWrite(me);
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [query, setQuery] = useState('');
  const [removing, setRemoving] = useState<WarrantyProductView | null>(null);
  const [error, setError] = useState<unknown>(null);

  const list = useQuery<WarrantyList>({
    queryKey: queryKeys.warranties.list(),
    queryFn: () => api.get<WarrantyList>('/finance/warranties'),
  });

  // The end of each warranty is also an event of the calendar.
  const refresh = () =>
    Promise.all([queryKeys.warranties.all, queryKeys.calendar.all].map((queryKey) => queryClient.invalidateQueries({ queryKey })));

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/finance/warranties/products/${id}`),
    onSuccess: async () => {
      setRemoving(null);
      await refresh();
    },
    onMutate: () => setError(null),
    // The dialog closes, so the reason is not hidden behind it.
    onError: (caught) => {
      setRemoving(null);
      setError(caught);
    },
  });

  async function attachInvoice(product: WarrantyProductView, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      await uploadWarrantyInvoice(product.id, file);
      await refresh();
    } catch (caught) {
      setError(caught);
    } finally {
      setUploading(false);
    }
  }

  if (list.isLoading) return <div className="empty">{t('loading')}</div>;
  // With a list already on screen, a failed refresh must not take the page and its open form away.
  if (list.isError && !list.data) return <ErrorAlert error={list.error} />;

  const products = (list.data?.products ?? []).filter((p) => matchesSearch(p, query));
  const today = list.data?.today ?? '';
  const editing = list.data?.products.find((p) => p.id === editingId);

  return (
    <>
      <div className="page-header">
        <h1>{t('title')}</h1>
        {writable && (
          <Button
            variant={creating ? 'secondary' : 'primary'}
            onClick={() => {
              setEditingId(null);
              setCreating(!creating);
            }}
            aria-expanded={creating}
          >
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

      {editing && writable && (
        <section aria-label={t('form.editTitle', { name: editing.name })}>
          <WarrantyForm
            key={editing.id}
            product={editing}
            onSaved={() => {
              setEditingId(null);
              void refresh();
            }}
            onCancel={() => setEditingId(null)}
          />
          <ProductWarranties key={`terms-${editing.id}`} product={editing} onChanged={refresh} />
        </section>
      )}

      {list.isError && <StaleDataAlert />}
      {uploading && <Loading label={t('uploading')} />}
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
        <DataTable<WarrantyProductView>
          caption={t('title')}
          rows={products}
          rowKey={(product) => product.id}
          columns={[
            {
              header: t('table.product'),
              cell: (product) => (
                <>
                  {product.name}
                  {product.brand ? <span className="muted"> · {product.brand}</span> : null}
                  {product.expense ? (
                    <div className="small muted">{t('table.fromExpense', { description: product.expense.description })}</div>
                  ) : null}
                </>
              ),
            },
            { header: t('table.store'), cell: (product) => product.storeName ?? '—' },
            {
              header: t('table.kind'),
              cell: (product) => {
                const warranty = nearestWarranty(product);
                if (!warranty) return t('table.noWarranty');
                const others = product.warranties.length - 1;
                return (
                  <>
                    {t(`kind.${warranty.kind}`)}
                    {others > 0 && <div className="small muted">{t('table.otherWarranties', { count: others })}</div>}
                  </>
                );
              },
            },
            {
              header: t('table.ends'),
              cell: (product) => {
                const warranty = nearestWarranty(product);
                return warranty ? formatDate(warranty.endDate) : '—';
              },
            },
            {
              header: t('table.status'),
              cell: (product) => {
                const warranty = nearestWarranty(product);
                return warranty ? t(`status.${warranty.status}`) : '—';
              },
            },
            {
              header: t('table.invoice'),
              cell: (product) => (
                <div className="file-action">
                  {product.hasInvoice ? (
                    <a href={`${API_BASE}/finance/warranties/products/${product.id}/invoice`} download>
                      {t('table.download')}
                    </a>
                  ) : (
                    <span className="muted">{t('table.noInvoice')}</span>
                  )}
                  {writable && (
                    <label className="button secondary">
                      {product.hasInvoice ? t('table.replaceInvoice') : t('table.attachInvoice')}
                      <input
                        type="file"
                        accept={INVOICE_TYPES.join(',')}
                        className="visually-hidden"
                        aria-label={t('table.invoiceFileFor', { name: product.name })}
                        onChange={(event) => void attachInvoice(product, event)}
                      />
                    </label>
                  )}
                </div>
              ),
            },
            ...(writable
              ? [
                  {
                    header: t('table.actions'),
                    cell: (product: WarrantyProductView) => (
                      <div className="file-action">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setCreating(false);
                            setEditingId(product.id);
                          }}
                        >
                          {t('table.edit')}
                        </Button>
                        <Button variant="danger" onClick={() => setRemoving(product)}>
                          {t('table.remove')}
                        </Button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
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
