// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BANK = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CARD = { id: 'a2', name: 'Cartão Teste', kind: 'LIABILITY', type: 'CREDIT_CARD', currency: 'EUR', status: 'ACTIVE' };
const CATEGORIES = [
  { id: 'out', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' },
  { id: 'in', parentId: 'root', name: 'Reembolsos', path: 'Casa › Reembolsos', type: 'INCOME' },
];
const record = (extra: Record<string, unknown>) => ({
  id: 'r2',
  lineNumber: 2,
  date: '2026-08-15',
  amount: '-30.000000',
  currency: 'EUR',
  description: 'Movimento sintético',
  externalId: null,
  verdict: 'NEW',
  duplicateReason: null,
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'out',
  ...extra,
});

const open = (account: { id: string; name: string }, line: Record<string, unknown>, result: unknown) => {
  const calls = mockApi({
    'GET /accounts': { body: [account] },
    'GET /categories/flat': { body: CATEGORIES },
    'GET /imports': { body: [] },
    'GET /cards': { body: account.id === 'a2' ? [{ id: 'card-1', accountId: 'a2', currency: 'EUR' }] : [] },
    'POST /imports': {
      body: {
        batchId: 'b-1',
        headers: [],
        warnings: [],
        records: [record(line)],
        summary: { total: 1, exactDuplicates: 0, probableDuplicates: 0, withErrors: 0, importable: 1 },
      },
    },
    'POST /imports/b-1/confirm': { body: result },
  });
  renderWithClient(<ImportPage me={ME} />);
  return calls;
};

const preview = async (account: { id: string; name: string }) => {
  await screen.findByRole('option', { name: `${account.name} (EUR)` });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: account.id } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByText('3. Rever antes de gravar');
};

const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ lan/ });
const bodies = (calls: FetchCall[]) =>
  calls
    .filter((c) => c.path === '/imports/b-1/confirm')
    .map((c) => (c.body as { selections: Array<Record<string, unknown>> }).selections);
const send = async (calls: FetchCall[], times: number) => {
  await waitFor(() => expect(confirmButton().disabled).toBe(false));
  fireEvent.click(confirmButton());
  await waitFor(() => expect(bodies(calls).length).toBe(times));
  return bodies(calls)[times - 1]!;
};

const DECLARATION = /Linha 2: declaro que é outro movimento/;

describe('card refund equal to one already imported (TRC-006, review F2)', () => {
  const REFUND = { amount: '12.000000', verdict: 'EXACT', cardCredit: { suggestion: null, existingPayment: null } };
  const chooseRefund = async () => {
    fireEvent.change(await screen.findByLabelText('O que é a linha 2'), { target: { value: 'REFUND' } });
    await screen.findByRole('option', { name: 'Casa › Reembolsos' });
    fireEvent.change(screen.getByLabelText('Categoria da linha 2'), { target: { value: 'in' } });
  };

  it('shows an unticked declaration and sends nothing until it is made', async () => {
    const calls = open(CARD, REFUND, { imported: 1, skipped: 0 });
    await preview(CARD);
    await chooseRefund();
    const declaration = screen.getByLabelText<HTMLInputElement>(DECLARATION);
    expect(declaration.checked).toBe(false);
    expect(screen.getByText(/Falta a declaração de outro movimento na linha 2/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Importar 1 / })).toBeNull();
    fireEvent.click(declaration);
    expect(await send(calls, 1)).toEqual([{ recordId: 'r2', cardLine: 'REFUND', categoryId: 'in', separateMovement: true }]);
  });
});

describe('a line refused as a possible duplicate can be declared (review F3)', () => {
  const REFUSED = {
    imported: 0,
    skipped: 1,
    errors: [{ recordId: 'r2', message: 'Possível duplicado: parece um pagamento de cartão já registado.' }],
  };

  it('offers the declaration, unticked, when the file is loaded again', async () => {
    const calls = open(BANK, {}, REFUSED);
    await preview(BANK);
    expect(screen.queryByLabelText(DECLARATION)).toBeNull();
    expect(await send(calls, 1)).toEqual([{ recordId: 'r2', categoryId: 'out' }]);
    await screen.findByRole('list', { name: 'Linhas não importadas' });

    await preview(BANK);
    // Refused before: no longer ticked for the person.
    expect(screen.getByLabelText<HTMLInputElement>('Importar linha 2').checked).toBe(false);
    expect(screen.getByText(/A confirmação anterior recusou esta linha/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Importar linha 2'));
    const declaration = screen.getByLabelText<HTMLInputElement>(DECLARATION);
    expect(declaration.checked).toBe(false);
    fireEvent.click(declaration);
    expect(await send(calls, 2)).toEqual([{ recordId: 'r2', categoryId: 'out', separateMovement: true }]);
  });

  it('offers no declaration after a refusal of another kind', async () => {
    const calls = open(BANK, {}, { imported: 0, skipped: 1, errors: [{ recordId: 'r2', message: 'Categoria não encontrada.' }] });
    await preview(BANK);
    await send(calls, 1);
    await screen.findByRole('list', { name: 'Linhas não importadas' });
    await preview(BANK);
    expect(screen.queryByLabelText(DECLARATION)).toBeNull();
  });
});
