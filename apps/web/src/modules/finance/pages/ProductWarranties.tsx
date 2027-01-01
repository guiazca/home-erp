import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { formatDate, todayIso } from '../../../lib/format';
import type { WarrantyKind, WarrantyProductView, WarrantyView } from '../../../lib/warranties';
import { Button, ConfirmDialog, DataTable, DateField, ErrorAlert, FormCard, useIsDirty } from '../../../ui';
import { WarrantyKindField } from './WarrantyKindField';

/** As garantias de um produto: a legal, a do fabricante e a extensão podem existir ao mesmo tempo. */
export function ProductWarranties({ product, onChanged }: { product: WarrantyProductView; onChanged: () => Promise<unknown> }) {
  const { t } = useTranslation('warranties');
  const [removing, setRemoving] = useState<WarrantyView | null>(null);
  const [added, setAdded] = useState(0);

  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/finance/warranties/warranties/${id}`),
    onSuccess: onChanged,
    onSettled: () => setRemoving(null),
  });

  return (
    <>
      <ErrorAlert error={remove.error} />
      {product.warranties.length > 0 && (
        <DataTable<WarrantyView>
          caption={t('terms.caption', { name: product.name })}
          rows={product.warranties}
          rowKey={(w) => w.id}
          columns={[
            { header: t('table.kind'), cell: (w) => t(`kind.${w.kind}`) },
            { header: t('terms.start'), cell: (w) => formatDate(w.startDate) },
            { header: t('table.ends'), cell: (w) => formatDate(w.endDate) },
            { header: t('table.status'), cell: (w) => t(`status.${w.status}`) },
            {
              header: t('table.actions'),
              cell: (w) => (
                <Button variant="secondary" onClick={() => setRemoving(w)}>
                  {t('terms.remove')}
                </Button>
              ),
            },
          ]}
        />
      )}
      {/* A new key after each warranty starts the next one from empty fields. */}
      <AddWarranty
        key={added}
        product={product}
        onAdded={async () => {
          await onChanged();
          setAdded((n) => n + 1);
        }}
      />
      {removing && (
        <ConfirmDialog
          title={t('terms.removeTitle', { kind: t(`kind.${removing.kind}`), date: formatDate(removing.endDate) })}
          confirmLabel={t('terms.remove')}
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(removing.id)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </>
  );
}

function AddWarranty({ product, onAdded }: { product: WarrantyProductView; onAdded: () => Promise<unknown> }) {
  const { t } = useTranslation('warranties');
  const [kind, setKind] = useState<WarrantyKind>('EXTENDED');
  const [startDate, setStartDate] = useState(product.purchaseDate ?? todayIso());
  const [endDate, setEndDate] = useState('');
  const [endMissing, setEndMissing] = useState(false);
  const dirty = useIsDirty([kind, startDate, endDate]);
  const add = useMutation({
    mutationFn: () => api.post(`/finance/warranties/products/${product.id}/warranties`, { kind, startDate, endDate }),
    onSuccess: onAdded,
  });

  return (
    <FormCard
      title={t('terms.add')}
      submitLabel={t('terms.add')}
      pending={add.isPending}
      error={add.error}
      dirty={dirty && !add.isSuccess}
      onSubmit={() => {
        setEndMissing(!endDate);
        if (endDate) add.mutate();
      }}
    >
      <div className="form-row">
        <WarrantyKindField value={kind} onChange={setKind} />
        <DateField label={t('terms.start')} value={startDate} onChange={setStartDate} required />
        <DateField
          label={t('form.endDate')}
          value={endDate}
          onChange={setEndDate}
          error={endMissing ? t('terms.endRequired') : undefined}
        />
      </div>
    </FormCard>
  );
}
