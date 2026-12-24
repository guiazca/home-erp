// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RefundPanel } from './RefundPanel';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import { amountFieldText } from '../../../lib/amount';
import { hasValue, type RefundCandidate, type RefundDetail } from '../../../lib/refunds';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const credit: RefundDetail = {
  role: 'CREDIT',
  transactionId: 'c1',
  date: '2026-11-20',
  description: 'Devolução da loja',
  currency: 'EUR',
  linkable: true,
  received: '300.000000',
  linked: '0.000000',
  unidentified: '300.000000',
  links: [],
};

const installment = (n: number): RefundCandidate => ({
  transactionId: `e${n}`,
  date: `2026-1${n}-05`,
  description: `Telemóvel (${n}/3)`,
  merchant: null,
  currency: 'EUR',
  gross: '100.000000',
  eligible: '100.000000',
  reasons: ['data próxima'],
  installment: { planId: 'p', sequence: n, total: 3 },
});

const routes = {
  'GET /finance/transactions/c1/refunds': { body: credit },
  'GET /finance/refunds/candidates?creditId=c1': { body: { items: [installment(1), installment(2), installment(3)], truncated: false } },
};

const open = () => renderWithClient(<RefundPanel me={ME} transactionId="c1" onClose={() => {}} />);
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(`Valor a associar a ${name}`);

describe('RefundPanel for a credit', () => {
  it('asks for suggestions only on request, with every amount empty and nothing to send', async () => {
    const calls = mockApi(routes);
    open();
    const start = await screen.findByRole('button', { name: 'Identificar como reembolso' });
    expect(document.activeElement?.getAttribute('aria-labelledby')).toBe('refund-panel-title');
    expect(calls.map((c) => c.path)).toEqual(['/finance/transactions/c1/refunds']);
    fireEvent.click(start);
    await screen.findByText('Telemóvel (1/3)');
    // The intro keeps the unidentified amount in bold, inside the sentence (catalog `distribution.intro`).
    expect(screen.getByText(/Indique quanto deste dinheiro/).textContent).toMatch(/Há\s+300,00\s*€\s+por identificar/);
    expect([1, 2, 3].map((n) => field(`Telemóvel (${n}/3)`).value)).toEqual(['', '', '']);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Associar' }).disabled).toBe(true);
    expect(calls.every((c) => c.method === 'GET')).toBe(true);
  });

  it('splits one refund over the installments and sends exactly what is on screen, as strings', async () => {
    const calls = mockApi({ ...routes, 'POST /finance/refunds/links': { status: 201, body: {} } });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Identificar como reembolso' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher as 3 prestações' }));
    fireEvent.change(field('Telemóvel (3/3)'), { target: { value: '99,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Associar (3)' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
      creditTransactionId: 'c1',
      allocations: [
        { expenseTransactionId: 'e1', amount: '100.00' },
        { expenseTransactionId: 'e2', amount: '100.00' },
        { expenseTransactionId: 'e3', amount: '99.50' },
      ],
    });
  });

  it('shows the refusal of the server and keeps what was typed', async () => {
    mockApi({
      ...routes,
      'POST /finance/refunds/links': {
        status: 400,
        body: { title: 'Pedido inválido', status: 400, detail: 'O total a associar excede o que falta identificar.' },
      },
    });
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Identificar como reembolso' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Preencher o elegível de Telemóvel (1/3)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Associar (1)' }));
    expect((await screen.findByRole('alert')).textContent).toContain('excede');
    expect(field('Telemóvel (1/3)').value).toBe('100,00');
  });
});

describe('RefundPanel for an expense', () => {
  const expense: RefundDetail = {
    role: 'EXPENSE',
    transactionId: 'c1',
    date: '2026-10-05',
    description: 'Casaco',
    currency: 'EUR',
    gross: '100.000000',
    reversed: '0.000000',
    refunded: '60.000000',
    net: '40.000000',
    links: [
      {
        id: 'l0',
        amount: '10.000000',
        currency: 'EUR',
        active: false,
        note: null,
        createdAt: '',
        unlinkedAt: '',
        unlinkReason: 'engano',
        other: { id: 'x', date: '2026-11-01', description: 'Entrada antiga' },
      },
      {
        id: 'l1',
        amount: '60.000000',
        currency: 'EUR',
        active: true,
        note: null,
        createdAt: '',
        unlinkedAt: null,
        unlinkReason: null,
        other: { id: 'y', date: '2026-11-10', description: 'Devolução' },
      },
    ],
  };

  it('tells gross, refunds and net apart, keeps history, and unlinks only with a reason', async () => {
    const calls = mockApi({
      'GET /finance/transactions/c1/refunds': { body: expense },
      'POST /finance/refunds/links/l1/unlink': { body: {} },
    });
    open();
    expect(await screen.findByText('Despesa bruta')).toBeTruthy();
    expect(screen.getByText('Reembolsos ligados')).toBeTruthy();
    expect(screen.getByText('Despesa líquida')).toBeTruthy();
    expect(screen.getByText('engano')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Identificar como reembolso' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /Desfazer a ligação/ })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer a ligação com Devolução' }));
    const reason = screen.getByLabelText<HTMLInputElement>('Motivo');
    expect(reason.required).toBe(true);
    fireEvent.change(reason, { target: { value: 'compra errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer ligação' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'compra errada' }));
  });
});

describe('amount text helpers', () => {
  it('keeps the digits and never rounds', () => {
    const filled = ['100.000000', '0.500000', '12.345000'].map((v) => amountFieldText(v, 'EUR'));
    expect(filled).toEqual(['100,00', '0,50', '12,345']);
    expect([hasValue('0.000000'), hasValue('0.000001'), hasValue(undefined)]).toEqual([false, true, false]);
  });
});

// The panel opens from a trigger that stays on the page, as in the transactions list.
function PanelHost() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Ver reembolsos de teste
      </button>
      {open && <RefundPanel me={ME} transactionId="c1" onClose={() => setOpen(false)} />}
    </>
  );
}

describe('RefundPanel focus (UI-013)', () => {
  it('returns the focus to the trigger when the panel is closed', async () => {
    mockApi(routes);
    renderWithClient(<PanelHost />);
    const trigger = screen.getByRole('button', { name: 'Ver reembolsos de teste' });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });
});
