// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import i18next from '../../../i18n';
import { WarrantiesPage } from './WarrantiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { WarrantyList } from '../../../lib/warranties';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const list: WarrantyList = {
  today: '2027-01-01',
  products: [
    {
      id: 'p1',
      name: 'Máquina de lavar',
      brand: 'Marca A',
      model: null,
      storeName: 'Loja Fictícia',
      purchaseDate: '2026-12-01',
      deliveryDate: null,
      notes: null,
      hasInvoice: true,
      expense: { id: 't1', date: '2026-12-01', description: 'Compra fictícia' },
      warranties: [{ id: 'w1', kind: 'LEGAL', startDate: '2026-12-01', endDate: '2027-01-20', notes: null, status: 'ENDING' }],
    },
    {
      id: 'p2',
      name: 'Torradeira',
      brand: null,
      model: null,
      storeName: null,
      purchaseDate: null,
      deliveryDate: null,
      notes: null,
      hasInvoice: false,
      expense: null,
      warranties: [{ id: 'w2', kind: 'EXTENDED', startDate: '2025-01-01', endDate: '2026-06-01', notes: null, status: 'ENDED' }],
    },
  ],
};

describe('warranties page', () => {
  it('lists every product in one table, soonest end first, with its status and invoice', async () => {
    mockApi({ 'GET /finance/warranties': { body: list } });
    renderWithClient(<WarrantiesPage me={ME} />);

    const rows = await screen.findAllByRole('row');
    // cabeçalho + 2 produtos
    expect(rows).toHaveLength(3);
    expect(rows[1]?.textContent).toContain('Máquina de lavar');
    expect(rows[1]?.textContent).toContain('A terminar');
    expect(rows[1]?.textContent).toContain('Despesa: Compra fictícia');
    expect(rows[1]?.textContent).toContain('Descarregar');
    expect(rows[2]?.textContent).toContain('Terminada');
    expect(rows[2]?.textContent).toContain('Sem nota');
  });

  it('shows the empty state when there are no products', async () => {
    mockApi({ 'GET /finance/warranties': { body: { today: '2027-01-01', products: [] } } });
    renderWithClient(<WarrantiesPage me={ME} />);
    expect(await screen.findByText('Ainda não há produtos com garantia.')).toBeTruthy();
  });

  it('filters by name, brand or store without accents or capitals', async () => {
    mockApi({ 'GET /finance/warranties': { body: list } });
    renderWithClient(<WarrantiesPage me={ME} />);
    await screen.findByText('Máquina de lavar');

    fireEvent.change(screen.getByLabelText('Pesquisar por nome, marca ou loja'), { target: { value: 'MAQUINA' } });
    expect(screen.queryByText('Torradeira')).toBeNull();
    expect(screen.getByText('Máquina de lavar')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Pesquisar por nome, marca ou loja'), { target: { value: 'zzz' } });
    expect(await screen.findByText('Nenhum produto corresponde à pesquisa.')).toBeTruthy();
  });

  it('shows the error when the list cannot be loaded', async () => {
    mockApi({ 'GET /finance/warranties': { status: 500, body: { title: 'falhou', status: 500 } } });
    renderWithClient(<WarrantiesPage me={ME} />);
    await waitFor(() => expect(screen.queryByText('A carregar…')).toBeNull());
    expect(document.querySelector('.alert, [role="alert"]')).not.toBeNull();
  });

  it('registers a product with its warranty from the form, dated from the purchase', async () => {
    const calls = mockApi({
      'GET /finance/warranties': { body: { today: '2027-01-01', products: [] } },
      'POST /finance/warranties/products': { status: 201, body: list.products[0] },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Novo produto' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('Indique o nome do produto.')).toBeTruthy();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: ' Forno ' } });
    fireEvent.change(screen.getByLabelText('Data de compra'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('Tipo de garantia'), { target: { value: 'EXTENDED' } });
    fireEvent.change(screen.getByLabelText('Fim da garantia'), { target: { value: '2029-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull());
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Forno',
      brand: null,
      storeName: null,
      purchaseDate: '2026-12-01',
      warranties: [{ kind: 'EXTENDED', startDate: '2026-12-01', endDate: '2029-12-01' }],
    });
  });

  it('gives the reason of the server when the invoice is refused, not a connection failure', async () => {
    mockApi({
      'GET /finance/warranties': { body: list },
      'POST /finance/warranties/products/p2/invoice': { status: 400, body: { status: 400, messageCode: 'ATTACHMENT_EMPTY' } },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    const file = new File([], 'vazio.pdf', { type: 'application/pdf' });
    fireEvent.change(await screen.findByLabelText('Nota ou recibo de Torradeira'), { target: { files: [file] } });
    expect((await screen.findByRole('alert')).textContent).toBe(i18next.t('ATTACHMENT_EMPTY', { ns: 'errors' }));
  });

  it('refuses a file that is too large or of another type before sending it', async () => {
    const calls = mockApi({ 'GET /finance/warranties': { body: list } });
    renderWithClient(<WarrantiesPage me={ME} />);
    const input = await screen.findByLabelText('Nota ou recibo de Torradeira');
    const large = new File(['x'], 'foto.jpg', { type: 'image/jpeg' });
    Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [large] } });
    expect((await screen.findByRole('alert')).textContent).toContain('10 MB');
    fireEvent.change(input, { target: { files: [new File(['x'], 'nota.heic', { type: 'image/heic' })] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('PDF, PNG'));
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('closes the dialog and shows the reason when a product cannot be removed', async () => {
    mockApi({
      'GET /finance/warranties': { body: list },
      'DELETE /finance/warranties/products/p1': { status: 404, body: { status: 404, messageCode: 'WARRANTY_PRODUCT_NOT_FOUND' } },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Remover' }))[0]!);
    const dialog = document.querySelector('dialog')!;
    fireEvent.click(within(dialog).getByText('Remover'));
    expect(await screen.findByText('Produto não encontrado.')).toBeTruthy();
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('offers no change to someone who can only read', async () => {
    mockApi({ 'GET /finance/warranties': { body: list } });
    renderWithClient(<WarrantiesPage me={{ ...ME, readOnly: true }} />);
    await screen.findByText('Máquina de lavar');
    expect(screen.queryByRole('button', { name: 'Novo produto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();
    expect(screen.queryByLabelText('Nota ou recibo de Torradeira')).toBeNull();
  });

  it('edits a product, and adds the extension to one that already has a warranty', async () => {
    const calls = mockApi({
      'GET /finance/warranties': { body: list },
      'POST /finance/warranties/products/p1/warranties': { status: 201, body: list.products[0] },
      'PATCH /finance/warranties/products/p1': { body: list.products[0] },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Editar' }))[0]!);

    // The extension starts on the purchase date unless the person says otherwise; the end is asked for.
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar garantia' }));
    expect(await screen.findByText('Indique o fim da garantia.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Fim da garantia'), { target: { value: '2031-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar garantia' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ kind: 'EXTENDED', startDate: '2026-12-01', endDate: '2031-12-01' });

    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull());
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
      name: 'Máquina de lavar',
      brand: 'Marca A',
      storeName: null,
      purchaseDate: '2026-12-01',
    });
  });

  it('removes one warranty after asking, and keeps the product', async () => {
    const calls = mockApi({
      'GET /finance/warranties': { body: list },
      'DELETE /finance/warranties/warranties/w1': { status: 204 },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Editar' }))[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Remover garantia' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    const dialog = document.querySelector('dialog')!;
    expect(dialog.textContent).toContain('20/01/2027');
    fireEvent.click(within(dialog).getByText('Remover garantia'));
    await waitFor(() => expect(document.querySelector('dialog')).toBeNull());
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual(['/finance/warranties/warranties/w1']);
  });

  it('says how many other warranties a product has', async () => {
    const product = list.products[0]!;
    const extension = { ...product.warranties[0]!, id: 'w9', kind: 'EXTENDED' as const, endDate: '2031-12-01' };
    mockApi({
      'GET /finance/warranties': { body: { ...list, products: [{ ...product, warranties: [...product.warranties, extension] }] } },
    });
    renderWithClient(<WarrantiesPage me={ME} />);
    expect(await screen.findByText('mais 1 garantia')).toBeTruthy();
  });
});
