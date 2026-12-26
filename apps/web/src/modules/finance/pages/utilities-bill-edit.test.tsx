// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Financial audit, FIN-004: a bill can be corrected and voided, and a likely duplicate is confirmed.
const provider = { id: 'p1', name: 'Fornecedor Sintético', serviceType: 'electricity', isActive: true, contractCount: 0, billCount: 1 };
const row = {
  id: 'b1',
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  totalAmount: '142.300000',
  currency: 'EUR',
  consumption: null,
  consumptionUnit: null,
  averageUnitPrice: null,
  lineCount: 0,
};
const detail = {
  id: 'b1',
  contractId: null,
  billNumber: 'F-1',
  periodStart: '2026-11-01',
  periodEnd: '2026-11-30',
  issueDate: '2026-11-30',
  dueDate: '2026-12-05',
  totalAmount: '142.300000',
  currency: 'EUR',
  previousReading: null,
  currentReading: null,
  consumption: null,
  consumptionUnit: null,
  readingKind: null,
  voided: false,
  lines: [],
};
const routes = (bill: Record<string, unknown> = row, extra: Parameters<typeof mockApi>[0] = {}) => ({
  'GET /finance/providers': { body: [provider] },
  'GET /finance/bills/history/p1': { body: [bill] },
  'GET /finance/bills/list/p1': { body: { items: [bill], nextCursor: null } },
  'GET /finance/contracts': { body: [] },
  'GET /finance/bills/b1': { body: detail },
  ...extra,
});

describe('correcting and voiding a bill (FIN-004)', () => {
  it('opens the bill as typed and sends the corrected amount', async () => {
    const calls = mockApi(routes(row, { 'PATCH /finance/bills/b1': { body: { id: 'b1' } } }));
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Corrigir a fatura de 01/11/2026' }));
    fireEvent.change(await screen.findByLabelText('Total'), { target: { value: '42,30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar correção' }));

    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        billNumber: 'F-1',
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        issueDate: '2026-11-30',
        dueDate: '2026-12-05',
        totalAmount: '42.30',
      }),
    );
  });

  it('asks for a reason and voids', async () => {
    const calls = mockApi(routes(row, { 'POST /finance/bills/b1/void': { body: { id: 'b1' } } }));
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Anular a fatura de 01/11/2026' }));
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'registada por engano' } });
    fireEvent.click(screen.getByRole('button', { name: 'Anular fatura' }));

    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/void'))?.body).toEqual({ reason: 'registada por engano' }));
  });

  it('marks a voided bill and offers nothing on it', async () => {
    mockApi(routes({ ...row, voided: true }));
    renderWithClient(<UtilitiesPage me={ME} />);

    expect(await screen.findByText('Anulada')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /fatura de 01\/11\/2026/ })).toBeNull();
  });

  it('registers a likely duplicate only after the person confirms', async () => {
    const calls = mockApi(
      routes(row, {
        'POST /finance/bills': (call) =>
          (call.body as { allowDuplicate?: boolean }).allowDuplicate
            ? { body: { id: 'b2' } }
            : { status: 409, body: { title: 'Conflict', status: 409, messageCode: 'BILL_POSSIBLE_DUPLICATE' } },
      }),
    );
    renderWithClient(<UtilitiesPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Registar fatura' }));
    fireEvent.change(screen.getByLabelText('Início do período'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Fim do período'), { target: { value: '2026-11-30' } });
    fireEvent.change(screen.getByLabelText('Total'), { target: { value: '142,30' } });
    fireEvent.submit(screen.getByLabelText('Total').closest('form')!);
    fireEvent.click(await screen.findByRole('button', { name: 'É outra fatura, registar mesmo assim' }));

    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect((calls.filter((c) => c.method === 'POST')[1]!.body as { allowDuplicate?: boolean }).allowDuplicate).toBe(true);
  });
});
