import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import { todayIso } from '../../../lib/format';
import type { WarrantyKind, WarrantyProductView } from '../../../lib/warranties';
import { DateField, FormCard, TextField, useIsDirty } from '../../../ui';
import { WarrantyKindField } from './WarrantyKindField';

/**
 * Um produto à mão: novo, com uma garantia opcional, ou os dados de um que já existe (as
 * garantias desse mudam-se em ProductWarranties). A garantia começa na data de compra, ou
 * hoje se ela não for indicada.
 */
export function WarrantyForm({ product, onSaved, onCancel }: { product?: WarrantyProductView; onSaved: () => void; onCancel: () => void }) {
  const { t } = useTranslation('warranties');
  const [name, setName] = useState(product?.name ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [storeName, setStoreName] = useState(product?.storeName ?? '');
  const [purchaseDate, setPurchaseDate] = useState(product?.purchaseDate ?? '');
  const [kind, setKind] = useState<WarrantyKind>('LEGAL');
  const [endDate, setEndDate] = useState('');
  const [nameMissing, setNameMissing] = useState(false);
  const dirty = useIsDirty([name, brand, storeName, purchaseDate, kind, endDate]);

  const save = useMutation({
    mutationFn: () => {
      const data = {
        name: name.trim(),
        brand: brand.trim() || null,
        storeName: storeName.trim() || null,
        purchaseDate: purchaseDate || null,
      };
      if (product) return api.patch(`/finance/warranties/products/${product.id}`, data);
      const warranties = endDate ? [{ kind, startDate: purchaseDate || todayIso(), endDate }] : [];
      return api.post('/finance/warranties/products', { ...data, warranties });
    },
    onSuccess: onSaved,
  });

  return (
    <FormCard
      title={product ? t('form.editTitle', { name: product.name }) : t('form.title')}
      submitLabel={save.isPending ? t('saving') : t('save')}
      pending={save.isPending}
      error={save.error}
      dirty={dirty && !save.isSuccess}
      focusOnMount
      onSubmit={() => {
        setNameMissing(!name.trim());
        if (name.trim()) save.mutate();
      }}
      onCancel={onCancel}
    >
      <TextField
        label={t('form.name')}
        value={name}
        onChange={setName}
        maxLength={200}
        error={nameMissing ? t('form.nameRequired') : undefined}
      />
      <div className="form-row">
        <TextField label={t('form.brand')} value={brand} onChange={setBrand} maxLength={100} />
        <TextField label={t('form.store')} value={storeName} onChange={setStoreName} maxLength={200} />
        <DateField label={t('form.purchaseDate')} value={purchaseDate} onChange={setPurchaseDate} />
      </div>
      {!product && (
        <div className="form-row">
          <WarrantyKindField value={kind} onChange={setKind} />
          <DateField label={t('form.endDate')} value={endDate} onChange={setEndDate} hint={t('form.endHint')} />
        </div>
      )}
    </FormCard>
  );
}
