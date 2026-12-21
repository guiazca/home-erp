import { type Category, type Me } from '../lib/api';
import type { BenefitCard, BenefitMovement } from '../lib/benefits';
import { formatDate, formatMoney } from '../lib/format';
import { Alert, Button, DataTable, ErrorAlert, StaleDataAlert } from '../ui';
import { SeparateMovementDeclaration, type LineRefusals } from './separate-movement';
import { FileLines } from './import-outcome';
import { type PreviewRecord, type Preview, type Choice, NO_DECLARATION } from './benefit-import-model';
import { reasonText } from '../lib/problem-text';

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
  confirmPending: boolean;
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
  confirmPending,
  onConfirm,
  onClose,
}: BenefitImportConfirmationProps) {
  return (
    <div className="card form-card">
      <h2>Confirmar importação</h2>
      <p className="small muted">
        Escolha o que registar. Valor negativo é uma compra; num valor positivo tem de dizer se é um carregamento ou o estorno de
        uma compra. Linhas já importadas de outro ficheiro não entram, mesmo que as marque.
      </p>
      {categoriesStale && <StaleDataAlert />}
      {preview.warnings.map((w, i) => <Alert tone="warning" key={i}>{reasonText(w)}</Alert>)}
      <FileLines physicalLines={preview.physicalLines} skippedLines={preview.skippedLines} />
      <ErrorAlert error={confirmError} />
      <DataTable
        caption="Linhas do extrato"
        rows={preview.records}
        rowKey={(r) => r.id}
        columns={[
          {
            header: 'Linha',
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
                    {r.verdict !== 'NEW' && <span className="badge badge--warning" title={r.duplicateReason ? reasonText(r.duplicateReason) : ''}>{r.verdict === 'EXACT' ? 'Já importada' : 'Parecida com outra'}</span>}
                    {r.errors.length > 0 && <span className="badge badge--negative">{r.errors.map(reasonText).join(', ')}</span>}
                    {r.duplicateReason && <span className="small muted"> {reasonText(r.duplicateReason)}</span>}
                  </span>
                </label>
                {Object.values(refusalOf(r) ?? {}).map((message) => (
                  <div key={message} className="small">
                    A confirmação anterior recusou esta linha: {message}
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
            header: 'Repetida',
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
                  Repete uma linha já importada e é outro movimento
                </label>
              ) : (
                '—'
              ),
          },
          { header: 'Valor', numeric: true, cell: (r) => (r.amount ? formatMoney(r.amount, card.currency, locale) : '—') },
          {
            header: 'O que é',
            cell: (r) =>
              r.amount?.startsWith('-') ? (
                <select aria-label={`Categoria da linha ${r.lineNumber}`} value={choices[r.id]?.categoryId ?? ''} onChange={(e) => decide(r, { categoryId: e.target.value }, Boolean(e.target.value))}>
                  <option value="">Categoria…</option>
                  {expenseCategories.map((c) => <option key={c.id} value={c.id}>{c.path}</option>)}
                </select>
              ) : (
                <>
                  <select aria-label={`Tipo da linha ${r.lineNumber}`} value={choices[r.id]?.benefitKind ?? ''} onChange={(e) => decide(r, { benefitKind: e.target.value as Choice['benefitKind'] }, e.target.value !== '')}>
                    <option value="">Carregamento ou estorno?</option>
                    <option value="TOP_UP">Carregamento</option>
                    <option value="REVERSAL">Estorno de uma compra</option>
                  </select>
                  {choices[r.id]?.benefitKind === 'REVERSAL' && (
                    <select aria-label={`Compra estornada na linha ${r.lineNumber}`} value={choices[r.id]?.reversalOfTransactionId ?? ''} onChange={(e) => update(r.id, { reversalOfTransactionId: e.target.value })}>
                      <option value="">Que compra?</option>
                      {reversible.map((m) => <option key={m.transactionId} value={m.transactionId}>{formatDate(m.date, locale)} · {m.description}</option>)}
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
            Falta a declaração de outro movimento na linha {undeclared.map((r) => r.lineNumber).join(', ')}.
          </span>
        )}
        <Button busy={confirmPending} disabled={selected.length === 0 || !selected.every(ready) || undeclared.length > 0} onClick={onConfirm}>
          Importar {selected.length} linha(s)
        </Button>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
      </div>
    </div>
  );
}
