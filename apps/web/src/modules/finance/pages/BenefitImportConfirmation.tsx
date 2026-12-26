import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type Category, type Me } from '../../../lib/api';
import type { BenefitCard, BenefitMovement } from '../../../lib/benefits';
import { formatDate, formatMoney } from '../../../lib/format';
import { Alert, Button, DataTable, ErrorAlert, StaleDataAlert, useFocusOnOpen } from '../../../ui';
import { SeparateMovementDeclaration, type LineRefusals } from './separate-movement';
import { FileLines } from './import-outcome';
import { type PreviewRecord, type Preview, type Choice, NO_DECLARATION } from './benefit-import-model';
import { reasonText } from '../../../lib/problem-text';

type BenefitImportConfirmationProps = {
  preview: Preview;
  card: BenefitCard;
  locale: Me['household']['locale'];
  categoriesStale: boolean;
  choices: Record<string, Choice>;
  refusalOf: (r: PreviewRecord) => LineRefusals | undefined;
  update: (id: string, patch: Partial<Choice>) => void;
  decide: (r: PreviewRecord, patch: Partial<Choice>, chosen: boolean) => void;
  expenseCategories: Category[];
  reversible: BenefitMovement[];
  selected: PreviewRecord[];
  undeclared: PreviewRecord[];
  ready: (r: PreviewRecord) => boolean;
  confirmError: unknown;
  confirmUncertain: boolean;
  confirmPending: boolean;
  confirmProgress: { done: number; total: number } | null;
  onConfirm: () => void;
  onClose: () => void;
};

/** Step 2: the lines of the statement, what each one is, and what is imported. */
export function BenefitImportConfirmation({
  preview,
  card,
  locale,
  categoriesStale,
  choices,
  refusalOf,
  update,
  decide,
  expenseCategories,
  reversible,
  selected,
  undeclared,
  ready,
  confirmError,
  confirmUncertain,
  confirmPending,
  confirmProgress,
  onConfirm,
  onClose,
}: BenefitImportConfirmationProps) {
  const { t } = useTranslation('benefits');
  const { t: ti } = useTranslation('imports');
  // The file step is replaced by this one when the file is previewed: the focus goes to its title.
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnOpen(heading);
  return (
    <div className="card form-card">
      <h2 ref={heading} tabIndex={-1}>
        {t('import.confirmTitle')}
      </h2>
      <p className="small muted">{t('import.confirmHint')}</p>
      {categoriesStale && <StaleDataAlert />}
      {preview.warnings.map((w, i) => (
        <Alert tone="warning" key={i}>
          {reasonText(w)}
        </Alert>
      ))}
      <FileLines physicalLines={preview.physicalLines} skippedLines={preview.skippedLines} />
      <ErrorAlert error={confirmError} />
      {confirmUncertain && <Alert tone="warning">{ti('page.mayHaveRecorded')}</Alert>}
      <DataTable
        caption={t('import.linesCaption')}
        rows={preview.records}
        rowKey={(r) => r.id}
        columns={[
          {
            header: t('import.colLine'),
            cell: (r) => (
              <div>
                <label className="row">
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={choices[r.id]?.include ?? false}
                    disabled={r.errors.length > 0 || !r.amount}
                    // Unticking takes the declarations back.
                    onChange={(e) => update(r.id, { include: e.target.checked, ...(e.target.checked ? {} : NO_DECLARATION) })}
                  />
                  <span>
                    {r.date ? formatDate(r.date, locale) : '—'} · {r.description}
                    {r.verdict !== 'NEW' && (
                      <span className="badge badge--warning" title={r.duplicateReason ? reasonText(r.duplicateReason) : ''}>
                        {r.verdict === 'EXACT' ? t('import.alreadyImported') : t('import.similar')}
                      </span>
                    )}
                    {r.errors.length > 0 && <span className="badge badge--negative">{r.errors.map(reasonText).join(', ')}</span>}
                    {r.duplicateReason && <span className="small muted"> {reasonText(r.duplicateReason)}</span>}
                  </span>
                </label>
                {Object.values(refusalOf(r) ?? {}).map((message) => (
                  <div key={message} className="small">
                    {t('import.refusedBefore', { message })}
                  </div>
                ))}
                {/* A line shown as already imported has its own declaration, in the next column. */}
                {refusalOf(r)?.imported && r.verdict !== 'EXACT' && choices[r.id]?.include && (
                  <SeparateMovementDeclaration
                    kind="imported"
                    line={r.lineNumber}
                    checked={choices[r.id]!.separateMovement}
                    onChange={(separateMovement) => update(r.id, { separateMovement })}
                  />
                )}
                {refusalOf(r)?.recorded && choices[r.id]?.include && (
                  <SeparateMovementDeclaration
                    kind="recorded"
                    line={r.lineNumber}
                    checked={choices[r.id]!.notRecordedMovement}
                    onChange={(notRecordedMovement) => update(r.id, { notRecordedMovement })}
                  />
                )}
              </div>
            ),
          },
          {
            header: t('import.colRepeated'),
            cell: (r) =>
              r.verdict === 'EXACT' ? (
                <label className="row small">
                  <input
                    type="checkbox"
                    style={{ width: 'auto' }}
                    checked={choices[r.id]?.separateMovement ?? false}
                    onChange={(e) =>
                      update(r.id, {
                        include: e.target.checked,
                        ...(e.target.checked ? { separateMovement: true } : NO_DECLARATION),
                      })
                    }
                  />
                  {t('import.repeatsImported')}
                </label>
              ) : (
                '—'
              ),
          },
          { header: t('import.colValue'), numeric: true, cell: (r) => (r.amount ? formatMoney(r.amount, card.currency, locale) : '—') },
          {
            header: t('import.colWhat'),
            cell: (r) =>
              r.amount?.startsWith('-') ? (
                <select
                  aria-label={t('import.categoryAria', { line: r.lineNumber })}
                  value={choices[r.id]?.categoryId ?? ''}
                  onChange={(e) => decide(r, { categoryId: e.target.value }, Boolean(e.target.value))}
                >
                  <option value="">{t('import.category')}</option>
                  {expenseCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.path}
                    </option>
                  ))}
                </select>
              ) : (
                <>
                  <select
                    aria-label={t('import.kindAria', { line: r.lineNumber })}
                    value={choices[r.id]?.benefitKind ?? ''}
                    onChange={(e) => decide(r, { benefitKind: e.target.value as Choice['benefitKind'] }, e.target.value !== '')}
                  >
                    <option value="">{t('import.kindChoose')}</option>
                    <option value="TOP_UP">{t('import.topUp')}</option>
                    <option value="REVERSAL">{t('import.reversal')}</option>
                  </select>
                  {choices[r.id]?.benefitKind === 'REVERSAL' && (
                    <select
                      aria-label={t('import.reversedAria', { line: r.lineNumber })}
                      value={choices[r.id]?.reversalOfTransactionId ?? ''}
                      onChange={(e) => update(r.id, { reversalOfTransactionId: e.target.value })}
                    >
                      <option value="">{t('import.whichPurchase')}</option>
                      {reversible.map((m) => (
                        <option key={m.transactionId} value={m.transactionId}>
                          {formatDate(m.date, locale)} · {m.description}
                        </option>
                      ))}
                    </select>
                  )}
                </>
              ),
          },
        ]}
      />
      <div className="row">
        {undeclared.length > 0 && (
          <span className="small muted" role="status">
            {t('import.missingDeclaration', { lines: undeclared.map((r) => r.lineNumber).join(', ') })}
          </span>
        )}
        <Button
          busy={confirmPending}
          busyLabel={confirmProgress ? ti('page.importingProgress', confirmProgress) : ti('page.importing')}
          disabled={confirmUncertain || selected.length === 0 || !selected.every(ready) || undeclared.length > 0}
          onClick={onConfirm}
        >
          {t('import.importCount', { count: selected.length })}
        </Button>
        <Button variant="secondary" onClick={onClose} disabled={confirmPending}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  );
}
