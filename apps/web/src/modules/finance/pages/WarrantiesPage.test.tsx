// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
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
});
