// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocumentInboxPage } from './DocumentInboxPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Dados sintéticos: NIF, números e nomes inventados.
const ID = (n: number) => `00000000-0000-4000-8000-0000000000${n}`;
const doc = (n: number, extra: Record<string, unknown> = {}) => ({
  id: ID(n),
  documentType: 'FT',
  documentDate: '2026-12-01',
  documentNumber: `FT SINT/${n}`,
  issuerNif: '999999990',
  grossTotal: '123.00',
  warnings: [],
  createdAt: '2026-12-01T10:00:00Z',
  ...extra,
});
const ACCOUNT = { id: ID(91), name: 'Conta corrente' };
const CARD = { id: ID(92), name: 'Cartão fictício' };
const CATEGORY = { id: ID(93), name: 'Saúde', type: 'EXPENSE', parentId: null };

const base = (inbox: unknown, extra: Record<string, unknown> = {}) => ({
  'GET /finance/documents/inbox': { body: inbox },
  'GET /finance/accounts': { body: [ACCOUNT] },
  'GET /finance/cards': { body: [] },
  'GET /finance/categories/flat': { body: [CATEGORY] },
  ...extra,
});

describe('DocumentInboxPage: paging the queue', () => {
  it('loads the next page with its cursor when "Carregar mais" is pressed', async () => {
    mockApi(
      base(
        { items: [doc(1)], nextCursor: 'c2' },
        {
          'GET /finance/documents/inbox?cursor=c2': { body: { items: [doc(2)], nextCursor: null } },
        },
      ),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText(/FT SINT\/2/)).toBeTruthy();
    expect(screen.getByText(/FT SINT\/1/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull());
  });
});

describe('DocumentInboxPage: empty and failed queues', () => {
  it('says there is nothing to review when the queue is empty', async () => {
    mockApi(base({ items: [], nextCursor: null }));
    renderWithClient(<DocumentInboxPage me={ME} />);

    expect(await screen.findByText('Nenhum documento por rever.')).toBeTruthy();
  });

  it('shows the server error when the queue cannot be read', async () => {
    mockApi({
      ...base(null),
      'GET /finance/documents/inbox': { status: 500, body: { title: 'Falha interna', status: 500, detail: 'Falha fictícia na fila.' } },
    });
    renderWithClient(<DocumentInboxPage me={ME} />);

    expect(await screen.findByText('Falha fictícia na fila.')).toBeTruthy();
    expect(screen.queryByText('Nenhum documento por rever.')).toBeNull();
  });
});

describe('DocumentInboxPage: what a document carries and what is sent', () => {
  it('lists the warnings the server attached to a document', async () => {
    mockApi(base({ items: [doc(1, { warnings: ['Data posterior à emissão fictícia'] })], nextCursor: null }));
    renderWithClient(<DocumentInboxPage me={ME} />);

    expect(await screen.findByText('Data posterior à emissão fictícia')).toBeTruthy();
  });

  it('sends a card as the destination when a card is chosen', async () => {
    const calls = mockApi(
      base(
        { items: [doc(1)], nextCursor: null },
        {
          'GET /finance/cards': { body: [CARD] },
          [`POST /finance/documents/inbox/${ID(1)}/approve`]: { body: { transactionId: 't1' } },
        },
      ),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);
    await screen.findByRole('option', { name: 'Cartão: Cartão fictício' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `card:${CARD.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Importar como despesa' }));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/approve'));
      expect(post!.body).toEqual({ cardId: CARD.id, categoryId: CATEGORY.id, currency: 'EUR' });
    });
  });

  it('keeps the currency in upper case', async () => {
    const calls = mockApi(
      base(
        { items: [doc(1)], nextCursor: null },
        { [`POST /finance/documents/inbox/${ID(1)}/approve`]: { body: { transactionId: 't1' } } },
      ),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);
    await screen.findByRole('option', { name: 'Conta: Conta corrente' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `account:${ACCOUNT.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });
    fireEvent.change(screen.getByLabelText('Moeda'), { target: { value: 'usd' } });
    fireEvent.click(screen.getByRole('button', { name: 'Importar como despesa' }));

    await waitFor(() => {
      const post = calls.find((c) => c.method === 'POST' && c.path.endsWith('/approve'));
      expect(post!.body).toMatchObject({ currency: 'USD' });
    });
  });

  it('shows the refusal when the approve request fails', async () => {
    mockApi(
      base(
        { items: [doc(1)], nextCursor: null },
        {
          [`POST /finance/documents/inbox/${ID(1)}/approve`]: {
            status: 422,
            body: { title: 'Não importável', status: 422, detail: 'Categoria inválida fictícia.' },
          },
        },
      ),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    await screen.findByText(/FT SINT\/1/);
    await screen.findByRole('option', { name: 'Conta: Conta corrente' });
    fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: `account:${ACCOUNT.id}` } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: CATEGORY.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Importar como despesa' }));

    expect(await screen.findByText('Categoria inválida fictícia.')).toBeTruthy();
  });

  it('shows the refusal when rejecting fails', async () => {
    mockApi(
      base(
        { items: [doc(1)], nextCursor: null },
        {
          [`POST /finance/documents/inbox/${ID(1)}/reject`]: {
            status: 409,
            body: { title: 'Conflito', status: 409, detail: 'Documento já tratado fictício.' },
          },
        },
      ),
    );
    renderWithClient(<DocumentInboxPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rejeitar' }));

    expect(await screen.findByText('Documento já tratado fictício.')).toBeTruthy();
  });
});
