// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from './InboxPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = {
  id: 'i1',
  kind: 'AMOUNT_MISMATCH',
  severity: 'MEDIUM',
  title: 'Diferença no pagamento',
  description: null,
  financialImpact: null,
  currency: 'EUR',
  status: 'OPEN',
  snoozedUntil: null,
  createdAt: '2026-11-27T03:00:00Z',
  subject: null,
  evidence: {
    explanation: 'Valor real diferente do esperado',
    expectedAmount: '100.00',
    actualAmount: '112.50',
    deltaAmount: '12.50',
    deltaPercent: '12.5',
  },
};

describe('percentagem da diferença com decimal português (UI-020)', () => {
  it('mostra 12,5% e não 12.5% na evidência', async () => {
    mockApi({ 'GET /inbox': { body: { items: [item], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver evidência' }));

    expect(await screen.findByText(/\(12,5%\)/)).toBeTruthy();
    expect(screen.queryByText(/12\.5%/)).toBeNull();
  });
});

describe('motivo de uma divergência (issue #286)', () => {
  const divergence = { ...item, id: 'd1', kind: 'DISCREPANCY', answer: null, answeredAt: null };

  it('envia o motivo escolhido para a API', async () => {
    const calls = mockApi({
      'GET /inbox': { body: { items: [divergence], nextCursor: null } },
      'PATCH /inbox/d1/answer': { body: { id: 'd1', answer: 'UNDUE_CHARGE', status: 'RESOLVED' } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Qual é o motivo/), { target: { value: 'UNDUE_CHARGE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar motivo' }));

    await vi.waitFor(() =>
      expect(calls).toContainEqual(expect.objectContaining({ method: 'PATCH', path: '/inbox/d1/answer', body: { answer: 'UNDUE_CHARGE' } })),
    );
  });

  it('mostra a razão devolvida pela API quando o motivo é recusado', async () => {
    mockApi({
      'GET /inbox': { body: { items: [divergence], nextCursor: null } },
      'PATCH /inbox/d1/answer': { status: 400, body: { title: 'Pedido inválido', detail: 'Indique o motivo em texto livre.', status: 400 } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Qual é o motivo/), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar motivo' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Indique o motivo em texto livre.');
  });
});
