// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { InboxPage } from './InboxPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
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
  evidence: { explanation: 'Valor real diferente do esperado' },
};
const ROUTES = { 'GET /finance/inbox': { body: { items: [item], nextCursor: null } } };

describe('InboxPage for a read-only member (UI-RO-01, #152)', () => {
  it('shows the item but no resolve, snooze, dismiss or check actions', async () => {
    mockApi(ROUTES);
    renderWithClient(<InboxPage me={READER} />);
    expect(await screen.findByText('Diferença no pagamento')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Resolvido' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adiar 7 dias' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ignorar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Verificar agora' })).toBeNull();
  });

  it('keeps the actions for a member who can write', async () => {
    mockApi(ROUTES);
    renderWithClient(<InboxPage me={ME} />);
    expect(await screen.findByRole('button', { name: 'Resolvido' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar agora' })).toBeTruthy();
  });
});
