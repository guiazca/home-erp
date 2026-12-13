// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccountsPage } from './AccountsPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
const ACCOUNT = {
  id: 'acc-1', name: 'Conta fictícia', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE',
  balance: '10.000000', institutionName: null, country: null, holderPersonId: null,
};

const open = (me: typeof ME) => {
  const calls: FetchCall[] = mockApi({
    'GET /accounts': { body: [ACCOUNT] },
    'GET /people': { body: [] },
  });
  renderWithClient(
    <MemoryRouter>
      <AccountsPage me={me} />
    </MemoryRouter>,
  );
  return calls;
};

describe('accounts screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows no creation button and no edit or archive actions, but keeps the list', async () => {
    open(READER);
    await screen.findByText(/Conta fictícia/);
    expect(screen.queryByRole('button', { name: 'Nova conta' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Arquivar|Reativar)$/ })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    await screen.findByText(/Conta fictícia/);
    expect(screen.getByRole('button', { name: 'Nova conta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Arquivar' })).toBeTruthy();
  });
});
