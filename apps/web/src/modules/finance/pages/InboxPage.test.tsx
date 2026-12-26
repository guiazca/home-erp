// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InboxPage } from './InboxPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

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
    mockApi({ 'GET /finance/inbox': { body: { items: [item], nextCursor: null } } });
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
      'GET /finance/inbox': { body: { items: [divergence], nextCursor: null } },
      'PATCH /finance/inbox/d1/answer': { body: { id: 'd1', answer: 'UNDUE_CHARGE', status: 'RESOLVED' } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Qual é o motivo/), { target: { value: 'UNDUE_CHARGE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar motivo' }));

    await vi.waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({ method: 'PATCH', path: '/finance/inbox/d1/answer', body: { answer: 'UNDUE_CHARGE' } }),
      ),
    );
  });

  it('mostra fornecedor, contrato, faturado e documentos de origem na evidência', async () => {
    const context = {
      provider: { id: 'p1', name: 'Telecom Ficticia' },
      contract: { id: 'c1', name: 'Internet' },
      period: { start: '2026-10-20', end: '2026-10-20' },
      amounts: { currency: 'EUR', expected: '39.900000', billed: '49.900000', debited: '49.900000', difference: '10.000000' },
      documents: [{ id: 'a1', label: 'Fatura de outubro', source: 'BILL' as const, sourceId: 'b1' }],
      bill: { id: 'b1' },
      transaction: null,
    };
    mockApi({ 'GET /finance/inbox': { body: { items: [{ ...divergence, context, group: { key: 'k', size: 1 } }], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver evidência' }));

    expect(await screen.findByText('Telecom Ficticia')).toBeTruthy();
    expect(screen.getByText('Internet')).toBeTruthy();
    expect(screen.getByText('Fatura de outubro')).toBeTruthy();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('oferece aplicar a resposta ao grupo e só envia applyToGroup quando marcado', async () => {
    const calls = mockApi({
      'GET /finance/inbox': { body: { items: [{ ...divergence, group: { key: 'k', size: 3 } }], nextCursor: null } },
      'PATCH /finance/inbox/d1/answer': { body: { id: 'd1', answer: 'UNDUE_CHARGE', status: 'RESOLVED', applied: 3 } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Qual é o motivo/), { target: { value: 'UNDUE_CHARGE' } });
    fireEvent.click(screen.getByLabelText(/Aplicar também aos outros 3 alertas semelhantes/));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar motivo' }));

    await vi.waitFor(() =>
      expect(calls).toContainEqual(
        expect.objectContaining({
          method: 'PATCH',
          path: '/finance/inbox/d1/answer',
          body: { answer: 'UNDUE_CHARGE', applyToGroup: true },
        }),
      ),
    );
  });

  it('mostra a razão devolvida pela API quando o motivo é recusado', async () => {
    mockApi({
      'GET /finance/inbox': { body: { items: [divergence], nextCursor: null } },
      'PATCH /finance/inbox/d1/answer': {
        status: 400,
        body: { title: 'Pedido inválido', detail: 'Indique o motivo em texto livre.', status: 400 },
      },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.change(await screen.findByLabelText(/Qual é o motivo/), { target: { value: 'OTHER' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar motivo' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Indique o motivo em texto livre.');
  });
});

describe('prazos a cumprir (C5, issue #28)', () => {
  it('shows overdue and due-soon money with its days, and an empty inbox still shows them', async () => {
    mockApi({
      'GET /finance/inbox': { body: { items: [], nextCursor: null } },
      'GET /finance/calendar/alerts': {
        body: {
          days: 7,
          items: [
            {
              id: 'a',
              title: 'Fatura de internet',
              date: '2026-11-20',
              outstanding: '30.000000',
              currency: 'EUR',
              daysLeft: -6,
              link: '/contratos',
            },
            { id: 'b', title: 'Seguro', date: '2026-11-28', outstanding: null, currency: null, daysLeft: 2, link: '/contratos' },
          ],
        },
      },
    });
    renderWithClient(<InboxPage me={ME} />);
    expect(await screen.findByRole('heading', { name: 'Prazos a cumprir' })).toBeTruthy();
    expect(screen.getByText('Em atraso há 6 dias')).toBeTruthy();
    expect(screen.getByText('Vence em 2 dias')).toBeTruthy();
    expect(screen.getByText(/valor por confirmar/)).toBeTruthy();
    expect(screen.getByText('Nada precisa da sua atenção.')).toBeTruthy();
  });

  it('says when the deadlines could not be loaded instead of hiding them', async () => {
    mockApi({ 'GET /finance/inbox': { body: { items: [], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />);
    expect(await screen.findByText('Não foi possível carregar os prazos a cumprir.')).toBeTruthy();
  });

  it('shows why a refused resolve did not happen, instead of leaving the card unchanged in silence (WEB-07-02)', async () => {
    mockApi({
      'GET /finance/inbox': { body: { items: [item], nextCursor: null } },
      'PATCH /finance/inbox/i1/resolve': { status: 500, body: { type: 'x', title: 'Falha fictícia ao resolver.', status: 500 } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ignorar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar e ignorar' }));

    expect(await screen.findByText('Falha fictícia ao resolver.')).toBeTruthy();
  });

  it('keeps the items shown and says so when the next page fails (WEB-07-12)', async () => {
    mockApi({
      'GET /finance/inbox': { body: { items: [item], nextCursor: 'c 2' } },
      'GET /finance/inbox?cursor=c%202': { status: 500, body: { type: 'x', title: 'Página fictícia indisponível.', status: 500 } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Página fictícia indisponível.')).toBeTruthy();
    expect(screen.getByText('Diferença no pagamento')).toBeTruthy();
  });
});

describe('falhas das ações da caixa de entrada (WEB-07-02)', () => {
  it('uma falha ao resolver mostra o erro no cartão e o cartão continua visível', async () => {
    mockApi({
      'GET /finance/inbox': { body: { items: [item], nextCursor: null } },
      'PATCH /finance/inbox/i1/resolve': { status: 500, body: { title: 'Falha interna', status: 500 } },
    });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Resolvido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar resolução' }));

    expect(await screen.findByText('Falha interna')).toBeTruthy();
    expect(screen.getByText('Diferença no pagamento')).toBeTruthy();
  });
});

describe('actions that end an alert are confirmed first (FIN-056)', () => {
  it.each(['Resolvido', 'Ignorar'])('«%s» sends nothing until confirmed, and nothing when the person goes back', async (name) => {
    const calls = mockApi({ 'GET /finance/inbox': { body: { items: [item], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name }));
    expect(screen.getByRole('dialog').textContent).toContain('Diferença no pagamento');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});
