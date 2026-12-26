// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { BillPayments } from './ContractChecks';
import { BillSettlement } from './BillSettlement';
import { mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settlement = {
  billId: 'b1',
  currency: 'EUR',
  billTotal: '100.000000',
  reduced: '0.000000',
  reopened: '0.000000',
  pending: '50.000000',
  billed: '100.000000',
  paid: '100.000000',
  outstanding: '0.000000',
  adjustments: [
    {
      id: 'adj1',
      kind: 'REDUCTION',
      amount: '10.000000',
      note: null,
      createdAt: '2026-11-25T10:00:00.000Z',
      revokedAt: null,
      revokeReason: null,
    },
  ],
};

const audit = {
  currency: 'EUR',
  contracted: '100.000000',
  billed: '100.000000',
  debited: '100.000000',
  status: 'PARTIALLY_PAID',
  findings: [],
  notes: [],
  payments: [
    { transactionId: 't1', date: '2026-11-20', description: 'Débito fictício', amount: '100.000000', accounts: ['Conta Ficticia'] },
  ],
};

describe('bill settlement for a read-only member (UI-RO-01, #152)', () => {
  const routes = { 'GET /finance/bills/b1/settlement': { body: settlement } };

  it('keeps the pending notice but offers no decision or cancel actions', async () => {
    mockApi(routes);
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable={false} />);
    expect(await screen.findByText(/Regularização pendente/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'O fornecedor reduziu a fatura' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'O valor volta a estar em dívida' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Anular a decisão/ })).toBeNull();
  });

  it('a member with write access still sees the decision actions', async () => {
    mockApi(routes);
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    expect(await screen.findByRole('button', { name: 'O fornecedor reduziu a fatura' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Anular a decisão/ })).toBeTruthy();
  });
});

describe('bill payments for a read-only member (UI-RO-01, #152)', () => {
  const routes = { 'GET /finance/bills/b1/audit': { body: audit } };

  it('lists the payments but offers no unlink, link or refresh actions', async () => {
    mockApi(routes);
    renderWithClient(<BillPayments billId="b1" currency="EUR" locale="pt-PT" writable={false} />);
    expect(await screen.findByText(/Débito fictício/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Desligar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ligar débito' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Atualizar/ })).toBeNull();
  });

  it('a member with write access still sees them', async () => {
    mockApi(routes);
    renderWithClient(<BillPayments billId="b1" currency="EUR" locale="pt-PT" writable />);
    expect(await screen.findByRole('button', { name: 'Desligar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ligar débito' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Atualizar/ })).toBeTruthy();
  });
});
