// @vitest-environment jsdom
/**
 * DE-12 (issue #173): the contract bills, the contract history and the household
 * invitations are read page by page. Real pages, fake HTTP server: every assertion
 * is on what the screen shows or on the request it sent.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { FamilyPage } from '../../../platform/pages/FamilyPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = {
  id: 'p1',
  name: 'Telecom Ficticia',
  serviceType: null,
  country: null,
  notes: null,
  isActive: true,
  contractCount: 1,
  billCount: 1,
};
const contract = {
  id: 'c1',
  name: 'Internet',
  provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: null,
  contractedAmount: '39.900000',
  discountAmount: null,
  toleranceAmount: '0.000000',
  expectedToday: '39.900000',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  endDate: null,
  promoEndsOn: null,
  isActive: true,
  billCount: 37,
};
const bill = (i: number, periodEnd: string) => ({ id: `b${i}`, periodEnd, totalAmount: '39.900000', currency: 'EUR' });
const calls = (list: FetchCall[], path: string) => list.filter((c) => c.method === 'GET' && c.path === path);

describe('DE-12: contract bills beyond the first page', () => {
  // Twenty bills of 2026 on the first page; the oldest one (2024) only on the next.
  const first = Array.from({ length: 20 }, (_, i) => bill(i, `2026-06-${String(i + 1).padStart(2, '0')}`));
  const oldest = bill(99, '2024-01-31');
  const base = {
    'GET /finance/contracts': { body: [contract] },
    'GET /finance/providers': { body: [provider] },
    'GET /finance/categories/flat': { body: [] },
    'GET /people': { body: [] },
    'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
    'GET /finance/transactions?kind=EXPENSE&limit=200': { body: { items: [], nextCursor: null } },
  };

  it('reaches a bill older than the first page and asks for the next page with the cursor', async () => {
    const list = mockApi({
      ...base,
      'GET /finance/contracts/c1/bills': { body: { items: first, nextCursor: 'b19' } },
      'GET /finance/contracts/c1/bills?cursor=b19': { body: { items: [oldest], nextCursor: null } },
    });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir cobranças' }));
    await screen.findByRole('option', { name: /20\/06\/2026/ });
    expect(screen.queryByRole('option', { name: /31\/01\/2024/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais faturas' }));

    expect(await screen.findByRole('option', { name: /31\/01\/2024/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /20\/06\/2026/ })).toBeTruthy();
    expect(calls(list, '/finance/contracts/c1/bills?cursor=b19')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Mostrar mais faturas' })).toBeNull();
  });
});

describe('DE-12: contract history beyond the first page', () => {
  const event = (i: number, changes: string) => ({
    action: 'contract.updated',
    occurredAt: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString(),
    changes,
  });
  const recent = Array.from({ length: 50 }, (_, i) => event(i + 10, `alteração recente ${i}`));
  const old = event(0, 'preço inicial de 2025');
  const base = {
    'GET /finance/contracts': { body: [contract] },
    'GET /finance/providers': { body: [provider] },
    'GET /finance/categories/flat': { body: [] },
    'GET /people': { body: [] },
    'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
  };

  it('shows the next page of changes on request, and no more button at the end', async () => {
    const list = mockApi({
      ...base,
      'GET /finance/contracts/c1/history': { body: { items: recent, nextCursor: 'h-last' } },
      'GET /finance/contracts/c1/history?cursor=h-last': { body: { items: [old], nextCursor: null } },
    });
    renderWithClient(<ContractsPage me={ME} />);
    // The history sits in the edit form of the contract.
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    expect(await screen.findByText('Histórico de alterações (50)')).toBeTruthy();
    expect(screen.queryByText(/preço inicial de 2025/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais alterações' }));

    expect(await screen.findByText(/preço inicial de 2025/)).toBeTruthy();
    expect(screen.getByText('Histórico de alterações (51)')).toBeTruthy();
    expect(calls(list, '/finance/contracts/c1/history?cursor=h-last')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Mostrar mais alterações' })).toBeNull();
  });

  it('keeps the more button when the first page has no tracked change', async () => {
    // The first page holds only untracked events (no `changes`): the price change is on the next page.
    const untracked = Array.from({ length: 50 }, (_, i) => ({
      action: 'contract.viewed',
      occurredAt: new Date(Date.UTC(2026, 1, 1) + i * 86_400_000).toISOString(),
      changes: null,
    }));
    const list = mockApi({
      'GET /finance/contracts': { body: [contract] },
      'GET /finance/providers': { body: [provider] },
      'GET /finance/categories/flat': { body: [] },
      'GET /people': { body: [] },
      'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
      'GET /finance/contracts/c1/history': { body: { items: untracked, nextCursor: 'h-last' } },
      'GET /finance/contracts/c1/history?cursor=h-last': { body: { items: [old], nextCursor: null } },
    });
    renderWithClient(<ContractsPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Mostrar mais alterações' }));

    expect(await screen.findByText(/preço inicial de 2025/)).toBeTruthy();
    expect(screen.getByText('Histórico de alterações (1)')).toBeTruthy();
    expect(calls(list, '/finance/contracts/c1/history?cursor=h-last')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Mostrar mais alterações' })).toBeNull();
  });
});

describe('DE-12: household invitations beyond the first page', () => {
  const invite = (id: string, email: string) => ({
    id,
    email,
    person: null,
    expiresAt: '2099-01-01T00:00:00.000Z',
    role: 'MEMBER',
    status: 'PENDING',
  });
  const first = Array.from({ length: 50 }, (_, i) => invite(`i${i}`, `recente${i}@exemplo.local`));

  it('lists the invitations of the next page, one request per page', async () => {
    const list = mockApi({
      'GET /people': { body: [] },
      // Invitations belong to the instance administrator.
      'GET /instance': { body: { registrationOpen: false, isInstanceAdmin: true } },
      'GET /members': { body: [] },
      'GET /invites': { body: { items: first, nextCursor: 'i49' } },
      'GET /invites?cursor=i49': { body: { items: [invite('old', 'antigo@exemplo.local')], nextCursor: null } },
    });
    renderWithClient(<FamilyPage me={ME} />);

    expect(await screen.findByText('recente0@exemplo.local')).toBeTruthy();
    expect(screen.queryByText('antigo@exemplo.local')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais convites' }));

    expect(await screen.findByText('antigo@exemplo.local')).toBeTruthy();
    expect(screen.getByText('recente0@exemplo.local')).toBeTruthy();
    expect(calls(list, '/invites')).toHaveLength(1);
    expect(calls(list, '/invites?cursor=i49')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Mostrar mais convites' })).toBeNull();
  });
});
