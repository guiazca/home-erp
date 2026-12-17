// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RatesPage } from './RatesPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Issue #152 (UI-009): a read-only member sees the rates but no control that registers one.
describe('quem só pode ler (issue #152)', () => {
  it('vê as taxas, mas não oferece registar uma nova', async () => {
    mockApi({
      'GET /exchange-rates': {
        body: {
          items: [
            { id: 'x1', fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.1650', referenceDate: '2026-12-01', source: 'Fonte de teste' },
          ],
          nextCursor: null,
        },
      },
    });
    renderWithClient(<RatesPage me={{ ...ME, readOnly: true }} />, { ...ME, readOnly: true });
    expect(await screen.findByText('Fonte de teste')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Registar taxa' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Registar/ })).toBeNull();
  });
});
