import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Category, type Me } from '../lib/api';
import type { BenefitCard, BenefitMovement } from '../lib/benefits';
import { formatDate, formatMoney } from '../lib/format';
import { Alert, Button, DataTable, ErrorAlert, FormCard, SelectField } from '../ui';
import { separateMovementFlag } from './separate-movement';
import { UNREADABLE_STATEMENT, decodeStatement } from './decode-statement';
import { FileLines, LineList, NO_SUGGESTION, notImportedLines, whyNotSent, type ConfirmResponse, type FileAccounting } from './import-outcome';

interface PreviewRecord {
  id: string;
  lineNumber: number;
  date: string | null;
  amount: string | null;
  description: string | null;
  verdict: 'EXACT' | 'PROBABLE' | 'NEW';
  duplicateReason: string | null;
  errors: string[];
  suggestedCategoryId: string | null;
}

type Preview = FileAccounting & { batchId: string; records: PreviewRecord[]; warnings: string[] };
type Selection = { recordId: string } & Record<string, unknown>;

interface Choice {
  include: boolean;
  categoryId: string;
  benefitKind: '' | 'TOP_UP' | 'REVERSAL';
  reversalOfTransactionId: string;
  separateMovement: boolean;
}

/** Column names of a CSV header line, using whichever of ; , or tab appears most. */
export function headerColumns(content: string): string[] {
  const line = content.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
  const delimiter = [';', ',', '\t'].sort((a, b) => line.split(b).length - line.split(a).length)[0]!;
  return line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, '')).filter(Boolean);
}
/** Each file starts from this: nothing chosen for one file applies to the next. */
const DEFAULT_MAPPING = { date: '', description: '', amount: '', dateFormat: 'DMY', decimalSeparator: ',' };
const guess = (columns: string[], pattern: RegExp) => columns.find((c) => pattern.test(c)) ?? '';

/**
 * Importação manual de um extrato CSV para um cartão. O servidor guarda o texto
 * descodificado (em UTF-8) e as linhas; nada é registado sem confirmação.
 */
export function BenefitImport({ me, card, movements, onClose }: { me: Me; card: BenefitCard; movements: BenefitMovement[]; onClose: () => void }) {
  const locale = me.household.locale;
  const queryClient = useQueryClient();
  const [file, setFile] = useState<{ name: string; content: string; columns: string[] } | null>(null);
  const [mapping, setMapping] = useState(DEFAULT_MAPPING);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [readError, setReadError] = useState<string | null>(null);
  const categories = useQuery<Category[]>({ queryKey: ['categories'], queryFn: () => api.get<Category[]>('/categories/flat') });
  const expenseCategories = (categories.data ?? []).filter((c) => c.type === 'EXPENSE' && c.parentId);
  const reversible = movements.filter((m) => m.status !== 'CANCELLED' && m.reversibleAmount !== '0.000000');

  // Each chosen file is a new attempt: late answers of a replaced one are ignored.
  const attempt = useRef(0);
  const read = async (input: HTMLInputElement, selected: File) => {
    const startedIn = ++attempt.current;
    analyse.reset();
    setReadError(null);
    setPreview(null);
    const refuse = (message: string) => {
      setReadError(message);
      setFile(null);
      input.value = '';
    };
    let bytes: ArrayBuffer;
    try {
      bytes = await selected.arrayBuffer();
    } catch {
      if (startedIn === attempt.current) refuse('Não foi possível ler o ficheiro.');
      return;
    }
    if (startedIn !== attempt.current) return;
    const content = decodeStatement(bytes);
    if (content === null) {
      refuse(UNREADABLE_STATEMENT);
      return;
    }
    const columns = headerColumns(content);
    setFile({ name: selected.name, content, columns });
    setMapping({
      ...DEFAULT_MAPPING,
      date: guess(columns, /^data|date/i),
      description: guess(columns, /descri|lan[cç]amento|memo/i),
      amount: guess(columns, /montante|valor|amount/i),
    });
  };

  const analyse = useMutation({
    mutationFn: (_startedIn: number) =>
      api.post<Preview>('/imports', {
        accountId: card.id,
        filename: file!.name,
        content: file!.content,
        mapping,
      }),
    onSuccess: (result, startedIn) => {
      if (startedIn !== attempt.current) return;
      setPreview(result);
      setChoices(
        Object.fromEntries(
          result.records.map((r) => [
            r.id,
            {
              // Only lines that look new start selected; positive lines wait for a decision.
              include: r.verdict === 'NEW' && r.errors.length === 0 && Boolean(r.amount?.startsWith('-')) && Boolean(r.suggestedCategoryId),
              categoryId: r.suggestedCategoryId ?? '',
              benefitKind: '',
              reversalOfTransactionId: '',
              separateMovement: false,
            } satisfies Choice,
          ]),
        ),
      );
    },
  });

  const selections = (): Selection[] =>
    preview!.records
      .filter((r) => choices[r.id]?.include)
      .map((r) => {
        const c = choices[r.id]!;
        const base = { recordId: r.id, ...separateMovementFlag({ repeatsImportedLine: c.separateMovement }) };
        return r.amount?.startsWith('-')
          ? { ...base, categoryId: c.categoryId || undefined }
          : { ...base, benefitKind: c.benefitKind || undefined, reversalOfTransactionId: c.reversalOfTransactionId || undefined };
      });

  const confirm = useMutation({
    mutationFn: (sent: Selection[]) => api.post<ConfirmResponse>(`/imports/${preview!.batchId}/confirm`, { selections: sent }),
    onSuccess: () => {
      for (const key of ['benefit-cards', 'benefit-movements', 'benefit-report', 'dashboard', 'transactions', 'accounts', 'calendar']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });

  const update = (id: string, patch: Partial<Choice>) => setChoices((all) => ({ ...all, [id]: { ...all[id]!, ...patch } }));
  // A line that looks like something already recorded is never ticked for the person.
  const decide = (r: PreviewRecord, patch: Partial<Choice>, chosen: boolean) =>
    update(r.id, r.verdict === 'NEW' ? { ...patch, include: chosen } : patch);
  const ready = (r: PreviewRecord) => {
    const c = choices[r.id];
    if (!c) return false;
    if (r.amount?.startsWith('-')) return Boolean(c.categoryId);
    return c.benefitKind === 'TOP_UP' || (c.benefitKind === 'REVERSAL' && Boolean(c.reversalOfTransactionId));
  };
  const selected = (preview?.records ?? []).filter((r) => choices[r.id]?.include);

  if (confirm.data) {
    const sent = new Set(confirm.variables.map((x) => x.recordId));
    const notImported = notImportedLines(
      preview!.records,
      sent,
      confirm.data,
      (r) =>
        whyNotSent(
          r,
          !r.amount?.startsWith('-')
            ? 'Não importada: não disse se é um carregamento ou um estorno.'
            : r.suggestedCategoryId
              ? undefined
              : NO_SUGGESTION,
        ),
      preview!.skippedLines,
    );
    return (
      <div className="card form-card">
        <Alert tone={notImported.length ? 'warning' : 'info'}>
          Importadas: {confirm.data.imported}. Não importadas: {notImported.length}.
          {notImported.length > 0 && <LineList label="Linhas não importadas" lines={notImported} />}
        </Alert>
        <Button onClick={onClose}>Fechar</Button>
      </div>
    );
  }

  if (!preview) {
    return (
      <FormCard
        title={`Importar extrato para «${card.name}»`}
        hint="Ficheiro CSV com uma linha de cabeçalho. Pré-visualiza antes de registar qualquer coisa."
        submitLabel="Pré-visualizar"
        pending={analyse.isPending}
        error={analyse.error}
        onSubmit={() => file && analyse.mutate(attempt.current)}
        onCancel={onClose}
      >
        <div className="field">
          <label htmlFor="bi-file">Ficheiro CSV</label>
          <input id="bi-file" type="file" accept=".csv,text/csv" required onChange={(e) => e.target.files?.[0] && void read(e.target, e.target.files[0])} />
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

  return (
    <div className="card form-card">
      <h2>Confirmar importação</h2>
      <p className="small muted">
        Escolha o que registar. Valor negativo é uma compra; num valor positivo tem de dizer se é um carregamento ou o estorno de
        uma compra. Linhas já importadas de outro ficheiro não entram, mesmo que as marque.
      </p>
      {preview.warnings.map((w) => <Alert tone="warning" key={w}>{w}</Alert>)}
      <FileLines physicalLines={preview.physicalLines} skippedLines={preview.skippedLines} />
      <ErrorAlert error={confirm.error} />
      <DataTable
        caption="Linhas do extrato"
        rows={preview.records}
        rowKey={(r) => r.id}
        columns={[
          {
            header: 'Linha',
            cell: (r) => (
              <label className="row">
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={choices[r.id]?.include ?? false}
                  disabled={r.errors.length > 0 || !r.amount}
                  onChange={(e) => update(r.id, { include: e.target.checked })}
                />
                <span>
                  {r.date ? formatDate(r.date, locale) : '—'} · {r.description}
                  {r.verdict !== 'NEW' && <span className="badge badge--warning" title={r.duplicateReason ?? ''}>{r.verdict === 'EXACT' ? 'Já importada' : 'Parecida com outra'}</span>}
                  {r.errors.length > 0 && <span className="badge badge--negative">{r.errors.join(', ')}</span>}
                  {r.duplicateReason && <span className="small muted"> {r.duplicateReason}</span>}
                </span>
              </label>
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
                    onChange={(e) => update(r.id, { separateMovement: e.target.checked, include: e.target.checked })}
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
        <Button busy={confirm.isPending} disabled={selected.length === 0 || !selected.every(ready)} onClick={() => confirm.mutate(selections())}>
          Importar {selected.length} linha(s)
        </Button>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
      </div>
    </div>
  );
}
