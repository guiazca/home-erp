// @vitest-environment jsdom
// Characterisation tests: they pin what the benefit-card import does today, so that
// splitting BenefitImport into smaller components cannot change it unnoticed.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { BenefitImport } from './BenefitImport';
import type { BenefitCard, BenefitMovement } from '../../../lib/benefits';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CARD = { id: 'b1', name: 'Refeição Teste', currency: 'EUR' } as BenefitCard;
const MOVEMENTS = [
  { transactionId: 't9', date: '2026-08-01', description: 'Almoço sintético', status: 'POSTED', reversibleAmount: '10.000000' },
] as unknown as BenefitMovement[];

const record = (over: Record<string, unknown>) => ({
  date: '2026-08-15',
  description: 'Linha sintética',
  duplicateReason: null,
  errors: [],
  suggestedCategoryId: null,
  ...over,
});

const RECORDS = [
  record({ id: 'r1', lineNumber: 1, amount: '5.000000', description: 'Carga sintética', verdict: 'NEW' }),
  record({ id: 'r2', lineNumber: 2, amount: '-30.000000', description: 'Compra sintética', verdict: 'NEW', suggestedCategoryId: 'out' }),
  record({
    id: 'r3',
    lineNumber: 3,
    amount: '-12.000000',
    description: 'Repetida sintética',
    verdict: 'EXACT',
    duplicateReason: { code: 'IMPORT_REASON_IDENTICAL_IMPORTED' },
  }),
  record({
    id: 'r4',
    lineNumber: 4,
    amount: '7.000000',
    description: 'Parecida sintética',
    verdict: 'PROBABLE',
    duplicateReason: { code: 'IMPORT_REASON_SAME_AMOUNT_NEARBY' },
  }),
];

const open = (routes: Record<string, unknown> = {}) => {
  const calls = mockApi({
    'GET /finance/categories/flat': { body: [{ id: 'out', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' }] },
    'POST /finance/imports': { body: { batchId: 'b-1', warnings: [], skippedLines: [], physicalLines: 5, records: RECORDS } },
    'POST /finance/imports/b-1/confirm': { body: { imported: 2, skipped: 0, errors: [] } },
    ...routes,
  });
  const onClose = vi.fn();
  renderWithClient(<BenefitImport me={ME} card={CARD} movements={MOVEMENTS} onClose={onClose} />);
  return { calls, onClose };
};

const preview = async () => {
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  await screen.findByLabelText('Formato da data');
  fireEvent.submit(screen.getByRole('button', { name: 'Pré-visualizar' }).closest('form')!);
  await screen.findByRole('heading', { name: 'Confirmar importação' });
};

const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ linha/ });
const confirmBodies = (calls: FetchCall[]) =>
  calls
    .filter((c) => c.path === '/finance/imports/b-1/confirm')
    .map((c) => (c.body as { selections: Array<Record<string, unknown>> }).selections);

describe('benefit import: the file step', () => {
  it('shows the title, the hint and the mapping fields after a file is chosen', async () => {
    open();
    expect(await screen.findByText('Importar extrato para «Refeição Teste»')).toBeTruthy();
    expect(screen.getByText('Ficheiro CSV com uma linha de cabeçalho. Pré-visualiza antes de registar qualquer coisa.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
      target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
    });
    expect(await screen.findByLabelText('Coluna da data')).toBeTruthy();
    expect(screen.getByLabelText('Coluna da descrição')).toBeTruthy();
    expect(screen.getByLabelText('Coluna do valor')).toBeTruthy();
    expect(screen.getByLabelText('Formato da data')).toBeTruthy();
    expect(screen.getByLabelText('Separador decimal')).toBeTruthy();
  });

  it('calls onClose from Cancelar without sending anything', () => {
    const { calls, onClose } = open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('benefit import: the confirmation table', () => {
  it('tells each kind of line apart and pre-selects only a new expense with a suggested category', async () => {
    open();
    await preview();
    const table = screen.getByRole('table', { name: 'Linhas do extrato' });
    expect(table).toBeTruthy();
    expect(screen.getByText(/Valor negativo é uma compra; num valor positivo tem de dizer se é um carregamento/)).toBeTruthy();

    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Compra sintética/ }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /Carga sintética/ }).checked).toBe(false);
    expect(screen.getByText('Já importada')).toBeTruthy();
    expect(screen.getByText('Parecida com outra')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Repete uma linha já importada e é outro movimento' })).toBeTruthy();
    expect(confirmButton().textContent).toBe('Importar 1 linha(s)');
  });

  it('offers the expense categories to a negative line, and the kind of movement to a positive one', async () => {
    open();
    await preview();
    const expense = screen.getByLabelText<HTMLSelectElement>('Categoria da linha 2');
    expect([...expense.options].map((o) => o.textContent)).toEqual(['Categoria…', 'Casa › Compras']);
    const kind = screen.getByLabelText<HTMLSelectElement>('Tipo da linha 1');
    expect([...kind.options].map((o) => o.textContent)).toEqual(['Carregamento ou estorno?', 'Carregamento', 'Estorno de uma compra']);
  });
});

describe('benefit import: a positive line needs its kind, and a reversal its purchase', () => {
  it('keeps the import disabled until the kind is chosen, then sends it', async () => {
    const { calls } = open();
    await preview();
    fireEvent.click(screen.getByRole('checkbox', { name: /Carga sintética/ }));
    expect(confirmButton().disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Tipo da linha 1'), { target: { value: 'TOP_UP' } });
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
    expect(confirmButton().textContent).toBe('Importar 2 linha(s)');
    fireEvent.click(confirmButton());

    await waitFor(() => expect(confirmBodies(calls)).toHaveLength(1));
    const sent = confirmBodies(calls)[0]!;
    expect(sent).toContainEqual(expect.objectContaining({ recordId: 'r1', benefitKind: 'TOP_UP' }));
    expect(sent).toContainEqual(expect.objectContaining({ recordId: 'r2', categoryId: 'out' }));
  });

  it('asks which purchase is reversed, and sends that movement with the reversal', async () => {
    const { calls } = open();
    await preview();
    fireEvent.click(screen.getByRole('checkbox', { name: /Carga sintética/ }));
    fireEvent.change(screen.getByLabelText('Tipo da linha 1'), { target: { value: 'REVERSAL' } });

    const which = screen.getByLabelText<HTMLSelectElement>('Compra estornada na linha 1');
    expect([...which.options].map((o) => o.value)).toEqual(['', 't9']);
    expect(confirmButton().disabled).toBe(true);
    fireEvent.change(which, { target: { value: 't9' } });
    await waitFor(() => expect(confirmButton().disabled).toBe(false));
    fireEvent.click(confirmButton());

    await waitFor(() => expect(confirmBodies(calls)).toHaveLength(1));
    expect(confirmBodies(calls)[0]).toContainEqual(
      expect.objectContaining({ recordId: 'r1', benefitKind: 'REVERSAL', reversalOfTransactionId: 't9' }),
    );
  });
});

describe('benefit import: the result', () => {
  it('says how many lines were imported and how many were not, with the reason', async () => {
    open();
    await preview();
    fireEvent.click(confirmButton());
    expect(await screen.findByText(/Importadas: 2\. Não importadas: 3\./)).toBeTruthy();
    // Each line left out says why: the kind is missing, or it is a duplicate nobody declared.
    expect(screen.getByRole('list', { name: 'Linhas não importadas' })).toBeTruthy();
    const text = document.body.textContent ?? '';
    expect(text).toContain('Linha 1: Não importada: não disse se é um carregamento ou um estorno.');
    expect(text).toContain('Linha 3: Não marcada: duplicado. Movimento idêntico já importado (mesma data, valor e descrição).');
    expect(text).toContain('Linha 4: Não marcada: possível duplicado. Existe um movimento do mesmo valor nesta conta em ±3 dias.');
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Carregar o ficheiro de novo' })).toBeNull();
  });

  it('calls onClose from Fechar', async () => {
    const { onClose } = open();
    await preview();
    fireEvent.click(confirmButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
