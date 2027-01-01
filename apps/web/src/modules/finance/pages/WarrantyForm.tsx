import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../../lib/api';
import type { WarrantyKind, WarrantyProductView } from '../../../lib/warranties';
import { Button, DateField, ErrorAlert, SelectField, TextField } from '../../../ui';

const KINDS: WarrantyKind[] = ['LEGAL', 'MANUFACTURER', 'EXTENDED'];

/** Hoje no calendário local: a garantia começa na data de compra, ou hoje se ela não for indicada. */
const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/**
 * Produto novo à mão. Pede a garantia só se houver fim; um produto sem garantia conhecida
 * (pão, por exemplo) também se pode registar, mas o formulário não o sugere.
 */
export function WarrantyForm({ onSaved, onCancel }: { onSaved: (product: WarrantyProductView) => void; onCancel: () => void }) {
  const { t } = useTranslation('warranties');
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [storeName, setStoreName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [kind, setKind] = useState<WarrantyKind>('LEGAL');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setNameMissing(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const product = await api.post<WarrantyProductView>('/finance/warranties/products', {
        name: name.trim(),
        brand: brand.trim() || null,
        storeName: storeName.trim() || null,
        purchaseDate: purchaseDate || null,
        warranties: endDate ? [{ kind, startDate: purchaseDate || todayIso(), endDate }] : [],
      });
      onSaved(product);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form-card" onSubmit={(event) => void submit(event)} noValidate aria-label={t('form.title')}>
      <h2>{t('form.title')}</h2>
      <TextField label={t('form.name')} value={name} onChange={setName} error={nameMissing ? t('form.nameRequired') : undefined} />
      <div className="form-row">
        <TextField label={t('form.brand')} value={brand} onChange={setBrand} />
        <TextField label={t('form.store')} value={storeName} onChange={setStoreName} />
        <DateField label={t('form.purchaseDate')} value={purchaseDate} onChange={setPurchaseDate} />
      </div>
      <div className="form-row">
        <SelectField label={t('form.kind')} value={kind} onChange={(value) => setKind(value as WarrantyKind)}>
          {KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`kind.${k}`)}
            </option>
          ))}
        </SelectField>
        <DateField label={t('form.endDate')} value={endDate} onChange={setEndDate} hint={t('form.endHint')} />
      </div>
      <ErrorAlert error={error} />
      <div className="form-actions">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </Button>
        <Button type="submit" variant="primary" busy={busy} busyLabel={t('saving')}>
          {t('save')}
        </Button>
      </div>
    </form>
  );
}
