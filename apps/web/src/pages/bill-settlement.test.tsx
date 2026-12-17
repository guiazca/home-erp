// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { BillSettlement } from './BillSettlement';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { BillSettlementDetail } from '../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const detail = (over: Partial<BillSettlementDetail> = {}): BillSettlementDetail => ({
  billId: 'b1', currency: 'EUR', billTotal: '50.000000', reduced: '0.000000', reopened: '0.000000', pending: '20.000000',
  billed: '50.000000', paid: '50.000000', outstanding: '0.000000', adjustments: [], ...over,
});

describe('BillSettlement (C7-C)', () => {
  it('warns without assuming debt, and records only after choosing and confirming', async () => {
    const calls = mockApi({ 'GET /bills/b1/settlement': { body: detail() }, 'POST /bills/b1/adjustments': { status: 201, body: {} } });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" />);
    expect(await screen.findByText(/nenhuma dívida nova é assumida/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'O fornecedor reduziu a fatura' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('nada fica em dívida');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ kind: 'REDUCTION', amount: '20.00' }));
  });

  it('shows nothing for a bill without returned money', async () => {
    const calls = mockApi({ 'GET /bills/b1/settlement': { body: detail({ pending: '0.000000' }) } });
    const { container } = renderWithClient(<BillSettlement billId="b1" locale="pt-PT" />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container.textContent).toBe('');
  });

  it('revokes a decision only with a reason', async () => {
    const adjustments = [{ id: 'a1', kind: 'REOPENED' as const, amount: '20.000000', note: null, createdAt: '2026-11-26T10:00:00Z', revokedAt: null, revokeReason: null }];
    const calls = mockApi({ 'GET /bills/b1/settlement': { body: detail({ pending: '0.000000', adjustments }) }, 'POST /bills/b1/adjustments/a1/revoke': { status: 201, body: {} } });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" />);
    fireEvent.click(await screen.findByRole('button', { name: /Anular a decisão «Volta a estar em dívida»/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Motivo'), { target: { value: 'engano' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Anular decisão' }));
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/revoke'))?.body).toEqual({ reason: 'engano' }));
  });
});

describe('BillSettlement for a read-only member (issue #152)', () => {
  it('shows the returned money but no decision or revoke control', async () => {
    const adjustments = [{ id: 'a1', kind: 'REOPENED' as const, amount: '20.000000', note: null, createdAt: '2026-11-26T10:00:00Z', revokedAt: null, revokeReason: null }];
    mockApi({ 'GET /bills/b1/settlement': { body: detail({ adjustments }) } });
    renderWithClient(<BillSettlement billId="b1" locale="pt-PT" />, { ...ME, readOnly: true });

    expect(await screen.findByText(/nenhuma dívida nova é assumida/)).toBeTruthy();
    expect(screen.getByText(/Volta a estar em dívida · /)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'O fornecedor reduziu a fatura' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'O valor volta a estar em dívida' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Anular a decisão/ })).toBeNull();
  });
});
