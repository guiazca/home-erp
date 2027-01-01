import { useTranslation } from 'react-i18next';
import { WARRANTY_KINDS, type WarrantyKind } from '../../../lib/warranties';
import { SelectField } from '../../../ui';

export function WarrantyKindField({ value, onChange }: { value: WarrantyKind; onChange: (kind: WarrantyKind) => void }) {
  const { t } = useTranslation('warranties');
  return (
    <SelectField label={t('form.kind')} value={value} onChange={(kind) => onChange(kind as WarrantyKind)}>
      {WARRANTY_KINDS.map((kind) => (
        <option key={kind} value={kind}>
          {t(`kind.${kind}`)}
        </option>
      ))}
    </SelectField>
  );
}
