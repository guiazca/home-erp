import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { Account } from '../../../lib/api';
import { Alert } from '../../../ui';
import type { StatementEncoding } from './decode-statement';
import { isImportTarget } from './import-detection';

/** Step 1: the destination account and the statement file. */
type UploadStepProps = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  accountId: string;
  onAccountChange: (accountId: string) => void;
  accounts: Account[] | undefined;
  fileInput: RefObject<HTMLInputElement | null>;
  onFile: (file: File) => void;
};

export function ImportUploadStep({ headingRef, accountId, onAccountChange, accounts, fileInput, onFile }: UploadStepProps) {
  const { t } = useTranslation('imports');
  return (
    <div className="card">
      <h2 ref={headingRef} tabIndex={-1}>
        {t('upload.title')}
      </h2>
      <div className="form-row">
        <div className="field">
          <label htmlFor="imp-account">{t('upload.account')}</label>
          <select id="imp-account" value={accountId} onChange={(e) => onAccountChange(e.target.value)} required>
            <option value="">{t('choose')}</option>
            {accounts?.filter(isImportTarget).map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="imp-file">{t('upload.file')}</label>
          <input
            id="imp-file"
            type="file"
            accept=".csv,.ofx,.qfx,.pdf,text/csv,text/plain,application/pdf"
            ref={fileInput}
            disabled={!accountId}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
            }}
            aria-describedby="imp-file-hint"
          />
          <span id="imp-file-hint" className="small muted">
            {t('upload.fileHint')}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Step 2 for a recognised bank layout: confirm the destination account. */
type DetectedStepProps = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  bank: string;
  filename: string;
  accountId: string;
  onAccountChange: (accountId: string) => void;
  accounts: Account[] | undefined;
  encoding: StatementEncoding | undefined;
  pending: boolean;
  onSubmit: () => void;
  /** Brazilian bank layouts state BRL; OFX and PDF do not, and the server checks their currency. */
  brazilian?: boolean;
};

export function ImportDetectedStep({
  headingRef,
  bank,
  filename,
  accountId,
  onAccountChange,
  accounts,
  encoding,
  pending,
  onSubmit,
  brazilian = true,
}: DetectedStepProps) {
  const { t } = useTranslation('imports');
  // Until an account is chosen and the list has loaded, there is no currency to compare: no warning yet.
  const chosen = accounts?.find((a) => a.id === accountId);
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h2 ref={headingRef} tabIndex={-1}>
        {t('detected.title', { bank })}
      </h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        <strong>{filename}</strong> · {t('detected.summary')}
      </p>
      <div className="field">
        <label htmlFor="det-account">{t('detected.account')}</label>
        <select id="det-account" value={accountId} onChange={(e) => onAccountChange(e.target.value)} required>
          {accounts?.filter(isImportTarget).map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} ({a.currency})
            </option>
          ))}
        </select>
      </div>
      {brazilian && chosen !== undefined && chosen.currency !== 'BRL' && (
        <div className="alert alert--warning" role="alert">
          {t('detected.brlMismatch')}
        </div>
      )}
      {encoding === 'windows-1252' && <Alert tone="warning">{t('encodingWarning')}</Alert>}
      <button type="submit" disabled={pending || !accountId}>
        {pending ? t('analysing') : t('analyse')}
      </button>
    </form>
  );
}
