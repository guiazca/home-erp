// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { ImportPage } from './ImportPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER = { ...ME, role: 'VIEWER', readOnly: true };
const ROUTES = {
  'GET /finance/accounts': {
    body: [{ id: 'a1', name: 'Conta Teste', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', status: 'ACTIVE' }],
  },
  'GET /finance/categories/flat': { body: [] },
  'GET /finance/imports': { body: { items: [], nextCursor: null } },
  'GET /finance/cards': { body: [] },
};

describe('ImportPage for a read-only member (UI-RO-01, #152)', () => {
  it('does not offer to start an import', async () => {
    mockApi(ROUTES);
    renderWithClient(<ImportPage me={READER} />);
    expect(await screen.findByText('Só pode consultar as importações anteriores.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Analisar ficheiro' })).toBeNull();
    expect(screen.queryByLabelText('Conta')).toBeNull();
  });

  it('still lets a full-access member start an import', async () => {
    mockApi(ROUTES);
    renderWithClient(<ImportPage me={ME} />);
    expect(await screen.findByLabelText('Conta')).toBeTruthy();
    expect(screen.queryByText('Só pode consultar as importações anteriores.')).toBeNull();
  });
});
