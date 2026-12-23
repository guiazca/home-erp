// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { RatesPage } from './RatesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const rate = {
  id: 'rate-1',
  fromCurrency: 'BRL',
  toCurrency: 'EUR',
  rate: '0.1650',
  referenceDate: '2026-12-01',
  source: 'Fonte ficticia',
  note: null,
  createdAt: '2026-12-01T10:00:00.000Z',
};

const open = (me: Me) => {
  mockApi({ 'GET /finance/exchange-rates': { body: { items: [rate], nextCursor: null } } });
  renderWithClient(<RatesPage me={me} />);
};

describe('exchange rates screen for a read-only member (UI-RO-01, #152)', () => {
  it('shows the rates but no registration form', async () => {
    open(READER);
    expect(await screen.findByText('Fonte ficticia')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registar taxa' })).toBeNull();
    expect(screen.queryByLabelText('Onde consultou a taxa')).toBeNull();
  });

  it('a member with write access still sees the form', async () => {
    open(ME);
    expect(await screen.findByText('Fonte ficticia')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registar taxa' })).toBeTruthy();
  });
});
