// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { BenefitImport } from './BenefitImport';
import type { BenefitCard } from '../../../lib/benefits';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };

const record = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-2.400000',
  currency: 'EUR',
  description: `Compra ${n}`,
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'c1',
  ...extra,
});

const PREVIEW = {
  batchId: 'b-1',
  headers: ['data', 'descricao', 'valor'],
  warnings: [],
  physicalLines: 9,
  skippedLines: [
    { lineNumber: 1, outcome: 'HEADER', reason: { code: 'IMPORT_REASON_TABLE_HEADER' }, text: 'data;descricao;valor' },
    { lineNumber: 8, outcome: 'IGNORED', reason: { code: 'IMPORT_REASON_BLANK_LINE' }, text: '' },
    { lineNumber: 9, outcome: 'REFUSED', reason: { code: 'IMPORT_REASON_QUOTE_NEVER_CLOSED' }, text: '"x' },
  ],
  records: [
    record(2),
    record(3),
    record(4, { verdict: 'PROBABLE', duplicateReason: { code: 'IMPORT_REASON_SAME_AMOUNT_NEARBY' } }),
    record(5, { verdict: 'EXACT', duplicateReason: { code: 'IMPORT_REASON_IDENTICAL_IMPORTED' } }),
    record(6, { date: null, errors: [{ code: 'IMPORT_REASON_DATE_INVALID_COLUMN', params: { column: 'data' } }] }),
    record(7, { suggestedCategoryId: null }),
  ],
  summary: { total: 6, exactDuplicates: 1, probableDuplicates: 1, withErrors: 1, importable: 3 },
};

const RESULT = {
  imported: 1,
  skipped: 1,
  errors: [{ recordId: 'r3', message: 'Recusada pelo servidor.', reason: { code: 'IMPORT_REFUSAL_UNKNOWN' } }],
  skippedLines: [],
};

const CSV = 'data;descricao;valor\n15/08/2026;Compra;-2,40\n';

const openPreview = async (result: unknown = RESULT) => {
  mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: PREVIEW },
    'POST /finance/imports/b-1/confirm': { body: result },
  });
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([CSV], 'a.csv')] } });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByLabelText('Importar linha 2');
};

const lineText = (list: HTMLElement, n: number) =>
  within(list)
    .getAllByRole('listitem')
    .find((li) => li.textContent.startsWith(`Linha ${n}:`))?.textContent ?? '';

const confirmTwo = async () => {
  const button = screen.getByRole('button', { name: /^Importar 2 / });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
  fireEvent.click(button);
  return screen.findByRole('list', { name: 'Linhas não importadas' });
};

describe('statement import: every line has a visible outcome (XIMP-002, IMP-011)', () => {
  it('does not call a line with an error new', async () => {
    await openPreview();
    const row = screen.getByLabelText('Importar linha 6').closest('tr')!;
    expect(within(row).getByText('Com erro')).toBeTruthy();
    expect(within(row).queryByText('Novo')).toBeNull();
  });

  it('shows the lines of the file that are not records, before confirming', async () => {
    await openPreview();
    const list = screen.getByRole('list', { name: 'Linhas do ficheiro que não são registos' });
    expect(screen.getByText(/9 linhas no ficheiro/)).toBeTruthy();
    expect(lineText(list, 1)).toContain('Cabeçalho da tabela.');
    expect(lineText(list, 8)).toContain('Linha em branco.');
    expect(lineText(list, 9)).toContain('Aspas abertas e nunca fechadas.');
  });

  it('lists every line that was not imported, with its number and reason', async () => {
    await openPreview();
    const list = await confirmTwo();
    expect(screen.getByText(/Importadas: 1\. Não importadas: 6\./)).toBeTruthy();
    expect(within(list).getAllByRole('listitem')).toHaveLength(6);
    expect(lineText(list, 3)).toContain('Esta linha não pôde ser importada.');
    expect(lineText(list, 3)).not.toContain('Recusada pelo servidor.');
    expect(lineText(list, 4)).toContain('possível duplicado');
    expect(lineText(list, 4)).toContain('Existe um movimento do mesmo valor nesta conta em ±3 dias.');
    expect(lineText(list, 5)).toContain('duplicado');
    expect(lineText(list, 6)).toContain('Data inválida');
    expect(lineText(list, 7)).toContain('sem categoria');
    expect(lineText(list, 9)).toContain('Aspas abertas');
    expect(lineText(list, 2)).toBe('');
    expect(screen.queryByText(/Ignoradas: 0/)).toBeNull();
  });

  it('gives the reason the server reports for a line that was already imported', async () => {
    await openPreview({
      imported: 1,
      skipped: 1,
      errors: [],
      skippedLines: [{ recordId: 'r3', reason: { code: 'IMPORT_REASON_ALREADY_IMPORTED' } }],
    });
    expect(lineText(await confirmTwo(), 3)).toContain('Esta linha já foi importada, por este pedido ou por outro desta importação.');
  });
});

describe('benefit card import: every line has a visible outcome (XIMP-002)', () => {
  it('lists the lines left unticked and the refused ones', async () => {
    mockApi({
      'GET /finance/categories/flat': { body: [CATEGORY] },
      'POST /finance/imports': { body: PREVIEW },
      'POST /finance/imports/b-1/confirm': { body: RESULT },
    });
    const card = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
    renderWithClient(<BenefitImport me={ME} card={card} movements={[]} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), { target: { files: [new File([CSV], 'a.csv')] } });
    await screen.findByLabelText('Formato da data');
    fireEvent.submit(screen.getByRole('button', { name: 'Pré-visualizar' }).closest('form')!);
    await screen.findByRole('list', { name: 'Linhas do ficheiro que não são registos' });
    fireEvent.click(screen.getByRole('button', { name: 'Importar 2 linha(s)' }));

    const list = await screen.findByRole('list', { name: 'Linhas não importadas' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(6);
    expect(lineText(list, 3)).toContain('Esta linha não pôde ser importada.');
    expect(lineText(list, 3)).not.toContain('Recusada pelo servidor.');
    expect(lineText(list, 4)).toContain('possível duplicado');
    expect(lineText(list, 9)).toContain('Aspas abertas');
  });
});

describe('statement import: a line sent without an answer is counted (WEB-11-02)', () => {
  it('says how many sent lines the answer does not account for, without naming them', async () => {
    await openPreview({ imported: 1, skipped: 0, errors: [], skippedLines: [] });
    const button = screen.getByRole('button', { name: /^Importar 2 / });
    await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false));
    fireEvent.click(button);

    expect(await screen.findByText(/1 linha enviada ficou sem resposta do servidor/)).toBeTruthy();
  });
});
