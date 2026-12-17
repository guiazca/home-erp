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

describe('issue #152: a read-only member sees the inbox but no write control', () => {
  it('shows the item and its evidence, but no resolve, snooze, ignore or run-checks control', async () => {
    mockApi({ 'GET /inbox': { body: { items: [item], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />, { ...ME, readOnly: true });

    expect(await screen.findByRole('heading', { name: 'Diferença no pagamento' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver evidência' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Verificar agora' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolvido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adiar 7 dias' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ignorar' })).toBeNull();
  });
});

describe('percentagem da diferença com decimal português (UI-020)', () => {
  it('mostra 12,5% e não 12.5% na evidência', async () => {
    mockApi({ 'GET /inbox': { body: { items: [item], nextCursor: null } } });
    renderWithClient(<InboxPage me={ME} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Ver evidência' }));

    expect(await screen.findByText(/\(12,5%\)/)).toBeTruthy();
    expect(screen.queryByText(/12\.5%/)).toBeNull();
  });
});
