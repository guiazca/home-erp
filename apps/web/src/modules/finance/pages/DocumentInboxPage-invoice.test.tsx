// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import i18next from '../../../i18n';
import { DocumentInboxPage } from './DocumentInboxPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DOC = {
  id: 'd1',
  issuerNif: '999999990',
  documentType: 'FT',
  documentNumber: 'SINT/1',
  documentDate: '2026-12-01',
  grossTotal: '123.00',
  warnings: [],
};
const FILE = new File(['%PDF-1.4'], 'nota fictícia.pdf', { type: 'application/pdf' });

/** Approves the only document with one product and its invoice. The document then leaves the list, as on the server. */
async function approveWithInvoice(upload: { status?: number; body?: unknown }) {
  let approved = false;
  const calls = mockApi({
    'GET /finance/documents/inbox': () => ({ body: { items: approved ? [] : [DOC], nextCursor: null } }),
    'GET /finance/accounts': { body: [{ id: 'a1', name: 'Conta fictícia', currency: 'EUR' }] },
    'GET /finance/cards': { body: [] },
    'GET /finance/categories/flat': { body: [{ id: 'c1', name: 'Casa', path: 'Casa', type: 'EXPENSE', parentId: null }] },
    'GET /finance/documents/inbox/d1/similar': { body: [] },
    'POST /finance/documents/inbox/d1/approve': () => {
      approved = true;
      return { body: { transactionId: 't1', productIds: ['p1'] } };
    },
    'POST /finance/warranties/products/p1/invoice': upload,
  });
  renderWithClient(<DocumentInboxPage me={ME} />);
  await screen.findByRole('option', { name: 'Conta: Conta fictícia' });
  await screen.findByRole('option', { name: 'Casa' });
  fireEvent.change(screen.getByLabelText('Conta ou cartão'), { target: { value: 'account:a1' } });
  fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'c1' } });
  fireEvent.click(screen.getByLabelText('Esta compra tem produtos com garantia?'));
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar produto' }));
  fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'Aspirador' } });
  fireEvent.click(screen.getByLabelText('Guardar a nota no sistema (opcional)'));
  fireEvent.change(screen.getByLabelText(/Ficheiro da nota ou recibo/), { target: { files: [FILE] } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Importar como despesa' })).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByRole('button', { name: 'Importar como despesa' }));
  expect(await screen.findByText('Nenhum documento por rever.')).toBeTruthy();
  return calls;
}

describe('DocumentInboxPage: keeping the invoice of an approved purchase', () => {
  it('sends the product with the approval and the file only to the product it created', async () => {
    const calls = await approveWithInvoice({ status: 201, body: {} });
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.path)).toEqual(['/finance/documents/inbox/d1/approve', '/finance/warranties/products/p1/invoice']);
    expect(posts[0]?.body).toMatchObject({ products: [{ name: 'Aspirador', purchaseDate: '2026-12-01', warranties: [] }] });
    expect(posts[1]?.body).toBe(FILE);
    expect(screen.queryByText(/mas a nota não/)).toBeNull();
  });

  it('still says the invoice was not kept, and why, after the document left the list', async () => {
    await approveWithInvoice({ status: 400, body: { status: 400, messageCode: 'ATTACHMENT_CONTENT_TYPE_MISMATCH' } });
    expect(await screen.findByText(/A despesa e os produtos de FT SINT\/1 ficaram guardados, mas a nota não/)).toBeTruthy();
    expect(screen.getByText(i18next.t('ATTACHMENT_CONTENT_TYPE_MISMATCH', { ns: 'errors' }))).toBeTruthy();
  });
});
