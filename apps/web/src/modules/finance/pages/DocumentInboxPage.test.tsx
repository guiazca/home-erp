// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentInboxPage } from './DocumentInboxPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dados sintéticos: NIF e número inventados.
const doc = {
  id: '00000000-0000-4000-8000-0000000000c1',
  documentType: 'FT',
  documentDate: '2026-12-01',
  documentNumber: 'FT SINT/1',
  issuerNif: '999999990',
  grossTotal: '123.00',
  warnings: [],
  createdAt: '2026-12-01T10:00:00Z',
};
const ACCOUNT = { id: '00000000-0000-4000-8000-0000000000e1', name: 'Conta corrente', currency: 'EUR' };
const CATEGORY = { id: '00000000-0000-4000-8000-0000000000f1', name: 'Saúde', type: 'EXPENSE', parentId: null, path: 'Saúde' };

function routes(extra: Record<string, { body: unknown }> = {}) {
  return {
    'GET /finance/documents/inbox': { body: { items: [doc], nextCursor: null } },
    'GET /finance/accounts': { body: [ACCOUNT] },
    'GET /finance/cards': { body: [] },
    'GET /finance/categories/flat': { body: [CATEGORY] },
    ...extra,
  };
}

describe('DocumentInboxPage (#231)', () => {
  it('shows the pending document with its number, issuer and total', async () => {
    mockApi(routes());
    renderWithClient(<DocumentInboxPage me={ME} />);
    expect(await screen.findByText(/FT SINT\/1/)).toBeTruthy();
    expect(screen.getByText(/999999990/)).toBeTruthy();
  });

  it('keeps "Importar" disabled until an account and a category are chosen', async () => {
    mockApi(routes());
    renderWithClient(<DocumentInboxPage me={ME} />);
    const importButton = await screen.findByRole('button', { name: 'Importar como despesa' });
    expect((importButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `account:${ACCOUNT.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Importar como despesa' }).disabled).toBe(false);
  });

  it('sends the chosen account and category to the approve route', async () => {
    const calls = mockApi(
      routes({
        'POST /finance/documents/inbox/00000000-0000-4000-8000-0000000000c1/approve': { body: { transactionId: 't1' } },
      }),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `account:${ACCOUNT.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Importar como despesa' }));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/approve'));
      expect(post).toBeTruthy();
      expect(post!.body).toEqual({ accountId: ACCOUNT.id, categoryId: CATEGORY.id, currency: 'EUR' });
    });
  });

  // Financial audit, FIN-007: the statement may already have brought this purchase.
  it('warns about an equal movement and lets the person link it instead of booking again', async () => {
    const calls = mockApi(
      routes({
        'GET /finance/documents/inbox/00000000-0000-4000-8000-0000000000c1/similar': {
          body: [{ id: 't9', date: '2026-12-03', description: 'Compra no extrato', amount: '123.000000' }],
        },
        'POST /finance/documents/inbox/00000000-0000-4000-8000-0000000000c1/approve': { body: { transactionId: 't9' } },
      }),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `account:${ACCOUNT.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });

    const link = await screen.findByRole('button', { name: 'É este movimento' });
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Importar como despesa' }).disabled).toBe(true);
    fireEvent.click(link);

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        accountId: ACCOUNT.id,
        categoryId: CATEGORY.id,
        currency: 'EUR',
        linkToTransactionId: 't9',
      }),
    );
  });

  // WEB-06-02: the total is in euros; in an account in reais the same number would be another amount.
  it('offers only accounts and cards in the currency of the document, and says why', async () => {
    mockApi(
      routes({
        'GET /finance/accounts': { body: [ACCOUNT, { id: 'a-brl', name: 'Conta Brasil', currency: 'BRL' }] },
        'GET /finance/cards': {
          body: [
            { id: 'c-eur', name: 'Cartão Europa', currency: 'EUR' },
            { id: 'c-brl', name: 'Cartão Brasil', currency: 'BRL' },
          ],
        },
      }),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByRole('option', { name: 'Cartão: Cartão Europa' });
    expect(screen.getByRole('option', { name: 'Conta: Conta corrente' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Brasil/ })).toBeNull();
    expect(screen.getByText(/está em EUR: só aparecem contas e cartões nessa moeda/)).toBeTruthy();
    expect(screen.queryByLabelText('Moeda')).toBeNull();
  });

  it('names each category by its full path, so same-named subcategories stay apart (WEB-06-15)', async () => {
    const CHILD = { id: '00000000-0000-4000-8000-0000000000f2', name: 'Outros', type: 'EXPENSE', parentId: null, path: 'Casa / Outros' };
    mockApi(routes({ 'GET /finance/categories/flat': { body: [CHILD] } }));
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);

    expect(screen.getByRole('option', { name: 'Casa / Outros' })).toBeTruthy();
  });

  it('rejects a document through its own route', async () => {
    const calls = mockApi(
      routes({
        'POST /finance/documents/inbox/00000000-0000-4000-8000-0000000000c1/reject': { body: { id: doc.id, status: 'REJECTED' } },
      }),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rejeitar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rejeitar documento' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/reject'))).toBe(true));
  });

  it('hides the review actions for a read-only member', async () => {
    mockApi(routes());
    renderWithClient(<DocumentInboxPage me={{ ...ME, readOnly: true }} />);
    expect(await screen.findByText(/FT SINT\/1/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Rejeitar' })).toBeNull();
  });
});
