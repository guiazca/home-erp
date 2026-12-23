// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dados sintéticos. Linha 3: um movimento manual registado, de igual valor e moeda, a 1 dia.
const ACCOUNT = { id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' };
const CATEGORY = { id: 'c1', parentId: 'root', name: 'Compras', path: 'Casa › Compras', type: 'EXPENSE' };
const record = (n: number, verdict: string, extra: Record<string, unknown> = {}) => ({
  id: `r${n}`,
  lineNumber: n,
  date: '2026-08-15',
  amount: '-700.000000',
  currency: 'EUR',
  description: `Renda ${n}`,
  externalId: null,
  verdict,
  duplicateReason: verdict === 'NEW' ? null : 'Parece repetida.',
  duplicateOfId: null,
  errors: [],
  suggestedCategoryId: 'c1',
  recordedCardPayment: null,
  cardCredit: null,
  linkCandidate: null,
  ...extra,
});
const MOVEMENT = { date: '2026-08-14', description: 'Renda paga em mão', amount: '-700.000000', currency: 'EUR' };
const linkOffer = { transactionId: 'tx-1', daysApart: 1, ambiguous: false, movement: MOVEMENT };
const previewWith = (linkCandidate: unknown) => ({
  batchId: 'b-1',
  headers: [],
  warnings: [],
  records: [record(2, 'EXACT'), record(3, 'PROBABLE', { linkCandidate })],
  summary: { total: 2, exactDuplicates: 1, probableDuplicates: 1, withErrors: 0, importable: 0 },
});

const openPreview = async (preview: unknown) => {
  const calls = mockApi({
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    'GET /finance/imports': { body: { items: [], nextCursor: null } },
    'GET /finance/cards': { body: [] },
    'POST /finance/imports': { body: preview },
    'POST /finance/imports/b-1/confirm': { body: { imported: 0, skipped: 0, errors: [], skippedLines: [] } },
  });
  renderWithClient(<ImportPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta Teste (EUR)' });
  fireEvent.change(screen.getByLabelText('Conta'), { target: { value: 'a1' } });
  fireEvent.change(screen.getByLabelText('Ficheiro CSV'), {
    target: { files: [new File(['data;descricao;valor\n1;2;3\n'], 'a.csv')] },
  });
  fireEvent.submit((await screen.findByRole('button', { name: 'Analisar ficheiro' })).closest('form')!);
  await screen.findByLabelText('Importar linha 2');
  await screen.findAllByRole('option', { name: 'Casa › Compras' });
  return calls;
};

const confirmButton = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Importar \d+ lan/ });
const sent = async (calls: FetchCall[]) => {
  fireEvent.click(confirmButton());
  await waitFor(() => expect(calls.some((c) => c.path === '/finance/imports/b-1/confirm')).toBe(true));
  return (calls.find((c) => c.path === '/finance/imports/b-1/confirm')!.body as { selections: Array<Record<string, unknown>> }).selections;
};

const pick = (value: string) => fireEvent.change(screen.getByLabelText('Movimento registado na linha 3'), { target: { value } });

describe('statement import: a line can be linked to a manual movement already recorded (#123, DE-11)', () => {
  it('shows the candidate movement with its date, description and amount', async () => {
    await openPreview(previewWith(linkOffer));
    const row = screen.getByLabelText('Movimento registado na linha 3').closest('tr')!;
    expect(row.textContent).toContain('Renda paga em mão');
    expect(row.textContent).toContain('14/08/2026');
    expect(row.textContent).toMatch(/700,00/);
    expect(screen.queryByLabelText('Importar linha 3')).toBeNull();
  });

  it('sends nothing for the line by default (Ignorar)', async () => {
    await openPreview(previewWith(linkOffer));
    expect(screen.getByLabelText<HTMLSelectElement>('Movimento registado na linha 3').value).toBe('');
    expect(confirmButton().disabled).toBe(true);
  });

  it('links the line to the existing movement without a category and without a new movement', async () => {
    const calls = await openPreview(previewWith(linkOffer));
    pick('LINK');
    expect(await sent(calls)).toEqual([{ recordId: 'r3', linkToTransactionId: 'tx-1' }]);
  });

  it('imports the line as another movement only with the declaration sent', async () => {
    const calls = await openPreview(previewWith(linkOffer));
    pick('SEPARATE');
    expect(screen.queryByText(/Nenhum movimento registado é sugerido para esta linha/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Importar linha 3'));
    expect(await sent(calls)).toEqual([{ recordId: 'r3', categoryId: 'c1', notRecordedMovement: true }]);
  });

  it('never links automatically when the candidate is ambiguous, and says so', async () => {
    await openPreview(previewWith({ ...linkOffer, ambiguous: true }));
    expect(screen.getByText(/Há mais de um movimento igual à mesma distância/)).toBeTruthy();
    expect(screen.getByLabelText<HTMLSelectElement>('Movimento registado na linha 3').value).toBe('');
    expect(confirmButton().disabled).toBe(true);
  });

  it('does not offer the link when the preview has no candidate', async () => {
    await openPreview(previewWith(null));
    expect(screen.queryByLabelText('Movimento registado na linha 3')).toBeNull();
    expect(screen.getByLabelText('Importar linha 3')).toBeTruthy();
  });
});
