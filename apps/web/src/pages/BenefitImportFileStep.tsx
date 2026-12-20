import type { BenefitCard } from '../lib/benefits';
import { Alert, FormCard, SelectField } from '../ui';
import type { Dispatch, SetStateAction } from 'react';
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
  return (
    <FormCard
      dirty={dirty}
      title={`Importar extrato para «${card.name}»`}
      hint="Ficheiro CSV com uma linha de cabeçalho. Pré-visualiza antes de registar qualquer coisa."
      submitLabel="Pré-visualizar"
      pending={pending}
      error={error}
      onSubmit={onSubmit}
      onCancel={onCancel}
    >
      <div className="field">
        <label htmlFor="bi-file">Ficheiro CSV</label>
        <input id="bi-file" type="file" accept=".csv,text/csv" required onChange={(e) => e.target.files?.[0] && void onRead(e.target, e.target.files[0])} />
      </div>
      {readError && <Alert>{readError}</Alert>}
      {file && (
        <div className="form-row">
          {(['date', 'description', 'amount'] as const).map((key) => (
            <SelectField
              key={key}
              label={{ date: 'Coluna da data', description: 'Coluna da descrição', amount: 'Coluna do valor' }[key]}
              value={mapping[key]}
              onChange={(v) => setMapping({ ...mapping, [key]: v })}
              required
            >
              <option value="">Escolher…</option>
              {file.columns.map((c) => <option key={c} value={c}>{c}</option>)}
            </SelectField>
          ))}
          <SelectField label="Formato da data" value={mapping.dateFormat} onChange={(v) => setMapping({ ...mapping, dateFormat: v })}>
            <option value="DMY">dia-mês-ano</option>
            <option value="ISO">ano-mês-dia</option>
            <option value="MDY">mês-dia-ano</option>
          </SelectField>
          <SelectField label="Separador decimal" value={mapping.decimalSeparator} onChange={(v) => setMapping({ ...mapping, decimalSeparator: v })}>
            <option value=",">vírgula</option>
            <option value=".">ponto</option>
          </SelectField>
        </div>
      )}
    </FormCard>
  );
}
