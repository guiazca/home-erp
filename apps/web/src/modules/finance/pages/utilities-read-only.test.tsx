// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const provider = { id: 'p1', name: 'Fornecedor Ficticio', serviceType: 'electricity', country: 'PT' };

const open = (me: Me) => {
  mockApi({
    'GET /finance/providers': { body: [provider] },
    'GET /finance/bills/history/p1': { body: [] },
    'GET /finance/contracts': { body: [] },
  });
  renderWithClient(<UtilitiesPage me={me} />);
};

describe('utilities screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows the provider but no create-provider or register-bill action', async () => {
    open(READER);
    expect(await screen.findByRole('heading', { name: 'Fornecedor Ficticio' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo fornecedor' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar fatura' })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByRole('heading', { name: 'Fornecedor Ficticio' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Novo fornecedor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registar fatura' })).toBeTruthy();
  });
});
