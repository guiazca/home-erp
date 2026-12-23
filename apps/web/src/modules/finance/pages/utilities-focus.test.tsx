// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

// Keyboard users open these forms from a toggle button: focus must move into the form (UI-013).
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = { id: 'p1', name: 'Fornecedor Ficticio', serviceType: 'electricity', country: 'PT' };

function renderPage() {
  mockApi({
    'GET /finance/providers': { body: [provider] },
    'GET /finance/bills/history/p1': { body: [] },
    'GET /finance/bills/list/p1': { body: { items: [], nextCursor: null } },
    'GET /finance/contracts': { body: [] },
  });
  return renderWithClient(<UtilitiesPage me={ME} />);
}

describe('utilities forms take the focus when opened (UI-013)', () => {
  it('moves the focus to the provider form title after «Novo fornecedor»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Novo fornecedor' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Novo fornecedor', level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });

  it('moves the focus to the bill form title after «Registar fatura»', async () => {
    renderPage();
    const trigger = await screen.findByRole('button', { name: 'Registar fatura' });
    trigger.focus();
    fireEvent.click(trigger);
    const heading = await screen.findByRole('heading', { name: 'Registar fatura — Fornecedor Ficticio' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});
