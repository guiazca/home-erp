// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { UtilitiesPage } from './UtilitiesPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const provider = { id: 'p1', name: 'Eletricidade Ficticia', serviceType: 'electricity', country: 'PT' };
const bill = {
  id: 'b1', periodStart: '2026-10-01', periodEnd: '2026-10-31', totalAmount: '45.500000', currency: 'EUR',
  consumption: '120.000000', consumptionUnit: 'kWh', averageUnitPrice: '0.379167', lineCount: 2,
};

describe('UtilitiesPage for a read-only member (issue #152)', () => {
  it('shows the bills and their payments, without the controls that register or change anything', async () => {
    mockApi({
      'GET /providers': { body: [provider] },
      'GET /bills/history/p1': { body: [bill] },
      'GET /bills/list/p1?limit=20': { body: { items: [bill], nextCursor: null } },
    });
    renderWithClient(<UtilitiesPage me={ME} />, { ...ME, readOnly: true });

    expect(await screen.findByRole('heading', { name: 'Eletricidade Ficticia' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: /Pagamentos da fatura de/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Novo fornecedor' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Registar fatura' })).toBeNull();
  });
});
