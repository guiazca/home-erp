// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ContractsPage } from './ContractsPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

// Keyboard users open these forms from a button: focus must move into the form, and return
// to the opener when it closes (UI-013).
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
  billCount: 0,
};
const contract = {
  id: 'c1',
  name: 'Internet',
  provider: { id: 'p1', name: 'Telecom Ficticia', serviceType: null },
  category: null,
  priceType: 'FIXED',
  customerRef: '****9876',
  contractedAmount: '39.900000',
  discountAmount: null,
  toleranceAmount: '0.000000',
  expectedToday: '39.900000',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  endDate: null,
  lockInUntil: null,
  noticePeriodDays: null,
  autoRenew: false,
  documentUrl: null,
  promoEndsOn: null,
  isActive: true,
  billCount: 0,
};

function renderPage() {
  mockApi({
    'GET /finance/contracts': { body: [contract] },
    'GET /finance/providers': { body: [provider] },
    'GET /finance/categories/flat': { body: [] },
    'GET /people': { body: [] },
    'GET /finance/contracts/c1/history': { body: { items: [], nextCursor: null } },
    'GET /finance/contracts/c1/bills': { body: { items: [], nextCursor: null } },
  });
  return renderWithClient(<ContractsPage me={ME} />);
}

describe('contract forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the form title after «Novo contrato»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Novo contrato' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo contrato', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the form title after «Editar» on a contract row', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Editar contrato', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the name field after «Editar» on a provider', async () => {
    renderPage();
    const toggle = await screen.findByRole('button', { name: 'Fornecedores' });
    fireEvent.click(toggle);
    const panel = screen.getByRole('heading', { name: 'Fornecedores', level: 2 }).closest('section') as HTMLElement;
    const trigger = within(panel).getByRole('button', { name: 'Editar' });
    trigger.focus();
    fireEvent.click(trigger);
    const name = await within(panel).findByLabelText('Nome (a editar)');
    await waitFor(() => expect(document.activeElement).toBe(name));
  });

  it('moves the focus back to the name field when the provider edit is cancelled', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Fornecedores' }));
    const panel = screen.getByRole('heading', { name: 'Fornecedores', level: 2 }).closest('section') as HTMLElement;
    fireEvent.click(within(panel).getByRole('button', { name: 'Editar' }));
    const cancel = await within(panel).findByRole('button', { name: 'Cancelar' });
    cancel.focus();
    fireEvent.click(cancel);
    await waitFor(() => expect(document.activeElement).toBe(within(panel).getByLabelText('Nome do novo fornecedor')));
  });
});
