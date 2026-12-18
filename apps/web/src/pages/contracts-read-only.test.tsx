// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { Me } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const provider = { id: 'p1', name: 'Telecom Ficticia', serviceType: null, country: null, notes: null, isActive: true, contractCount: 1, billCount: 0 };
const contract = {
  id: 'c1', name: 'Internet', provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null }, category: null,
  priceType: 'FIXED', customerRef: '****9876', contractedAmount: '39.900000', discountAmount: null, toleranceAmount: '0.000000',
  expectedToday: '39.900000', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', endDate: null, promoEndsOn: null,
  isActive: true, billCount: 0,
};

const open = (me: Me) => {
  mockApi({
    'GET /contracts': { body: [contract] },
    'GET /providers': { body: [provider] },
    'GET /categories/flat': { body: [] },
    'GET /people': { body: [] },
  });
  renderWithClient(
    <MemoryRouter>
      <ContractsPage me={me} />
    </MemoryRouter>,
  );
};

describe('contracts screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows contracts and suppliers but no create, edit or supplier-management actions', async () => {
    open(READER);
    expect(await screen.findByText('Internet')).toBeTruthy();
    expect(screen.getByText('Telecom Ficticia', { exact: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo contrato' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Criar fornecedor' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arquivar' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Fornecedores' })).toBeTruthy();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByText('Internet')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo contrato' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fornecedores' })).toBeTruthy();
  });
});
