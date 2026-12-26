// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BillSettlement } from './BillSettlement';
import { setHouseholdTimeZone } from '../../../lib/format';
import { mockApi, renderWithClient } from '../../../test-utils';
import type { BillSettlementDetail } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const detail = (over: Partial<BillSettlementDetail> = {}): BillSettlementDetail => ({
  billId: 'b1',
  currency: 'EUR',
  billTotal: '50.000000',
  reduced: '0.000000',
  reopened: '0.000000',
  pending: '20.000000',
  billed: '50.000000',
  paid: '50.000000',
  outstanding: '0.000000',
  adjustments: [],
  ...over,
});

describe('BillSettlement (C7-C)', () => {
  it('warns without assuming debt, and records only after choosing and confirming', async () => {
    const calls = mockApi({
      'GET /finance/bills/b1/settlement': { body: detail() },
      'POST /finance/bills/b1/adjustments': { status: 201, body: {} },
    });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    expect(await screen.findByText(/nenhuma dívida nova é assumida/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'O fornecedor reduziu a fatura' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('nada fica em dívida');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ kind: 'REDUCTION', amount: '20.00' }));
  });

  it('shows nothing for a bill without returned money', async () => {
    const calls = mockApi({ 'GET /finance/bills/b1/settlement': { body: detail({ pending: '0.000000' }) } });
    const { container } = renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe('');
  });

  it('revokes a decision only with a reason', async () => {
    const adjustments = [
      {
        id: 'a1',
        kind: 'REOPENED' as const,
        amount: '20.000000',
        note: null,
        createdAt: '2026-11-26T10:00:00Z',
        revokedAt: null,
        revokeReason: null,
      },
    ];
    const calls = mockApi({
      'GET /finance/bills/b1/settlement': { body: detail({ pending: '0.000000', adjustments }) },
      'POST /finance/bills/b1/adjustments/a1/revoke': { status: 201, body: {} },
    });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    fireEvent.click(await screen.findByRole('button', { name: /Anular a decisão «Volta a estar em dívida»/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'engano' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular decisão' }));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/revoke'))?.body).toEqual({ reason: 'engano' }));
  });

  it("dates a decision in the household's time zone, not in UTC (FIN-054)", async () => {
    setHouseholdTimeZone('Europe/Lisbon');
    const adjustments = [
      {
        id: 'a1',
        kind: 'REOPENED' as const,
        amount: '20.000000',
        note: null,
        // 00:30 of the next day in Lisbon (summer time).
        createdAt: '2026-07-01T23:30:00Z',
        revokedAt: null,
        revokeReason: null,
      },
    ];
    mockApi({ 'GET /finance/bills/b1/settlement': { body: detail({ pending: '0.000000', adjustments }) } });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" writable />);
    expect(await screen.findByText(/^02\/07\/2026/)).toBeTruthy();
    setHouseholdTimeZone(undefined);
  });
});
