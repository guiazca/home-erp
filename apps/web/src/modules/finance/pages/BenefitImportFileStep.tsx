import type { BenefitCard } from '../../../lib/benefits';
import { Alert, FormCard, SelectField } from '../../../ui';
import type { Dispatch, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_MAPPING } from './benefit-import-model';

type BenefitImportFileStepProps = {
  card: BenefitCard;
  dirty: boolean;
  file: { name: string; content: string; columns: string[] } | null;
  mapping: typeof DEFAULT_MAPPING;
  setMapping: Dispatch<SetStateAction<typeof DEFAULT_MAPPING>>;
  readError: string | null;
  onRead: (input: HTMLInputElement, selected: File) => Promise<void>;
  pending: boolean;
  error: unknown;
  onSubmit: () => void;
  onCancel: () => void;
};

/** Step 1: the CSV file, and the columns it has to be mapped. */
export function BenefitImportFileStep({
  card,
  dirty,
  file,
  mapping,
  setMapping,
  readError,
  onRead,
  pending,
  error,
  onSubmit,
  onCancel,
}: BenefitImportFileStepProps) {
  const { t } = useTranslation('benefits');
  return (
    <FormCard
      dirty={dirty}
      title={t('import.fileTitle', { name: card.name })}
      hint={t('import.fileHint')}
      submitLabel={t('import.preview')}
      pending={pending}
      error={error}
      onSubmit={onSubmit}
      onCancel={onCancel}
      focusOnMount
    >
      <div className="field">
        <label htmlFor="bi-file">{t('import.csvFile')}</label>
        <input
          id="bi-file"
          type="file"
          accept=".csv,text/csv"
          required
          onChange={(e) => e.target.files?.[0] && void onRead(e.target, e.target.files[0])}
        />
      </div>
      {readError && <Alert>{readError}</Alert>}
      {file && (
        <div className="form-row">
          {(['date', 'description', 'amount'] as const).map((key) => (
            <SelectField
              key={key}
              label={{ date: t('import.dateColumn'), description: t('import.descriptionColumn'), amount: t('import.amountColumn') }[key]}
              value={mapping[key]}
              onChange={(v) => setMapping({ ...mapping, [key]: v })}
              required
            >
              <option value="">{t('import.choose')}</option>
              {file.columns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectField>
          ))}
          <SelectField
            label={t('import.dateFormat')}
            value={mapping.dateFormat}
            onChange={(v) => setMapping({ ...mapping, dateFormat: v })}
          >
            <option value="DMY">{t('import.dayMonthYear')}</option>
            <option value="ISO">{t('import.yearMonthDay')}</option>
            <option value="MDY">{t('import.monthDayYear')}</option>
          </SelectField>
          <SelectField
            label={t('import.decimalSeparator')}
            value={mapping.decimalSeparator}
            onChange={(v) => setMapping({ ...mapping, decimalSeparator: v })}
          >
            <option value=",">{t('import.comma')}</option>
            <option value=".">{t('import.dot')}</option>
          </SelectField>
        </div>
      )}
    </FormCard>
  );
}
