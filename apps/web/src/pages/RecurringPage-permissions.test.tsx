// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecurringPage } from './RecurringPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Issue #152 (UI-009): a read-only member sees the recurring rules but no control that changes them.
describe('quem só pode ler (issue #152)', () => {
  it('vê as recorrências, mas não oferece criar, editar nem pausar', async () => {
    mockApi({
      'GET /recurring': {
        body: [
          {
            id: 'rr1',
            name: 'Renda de teste',
            frequency: 'MONTHLY',
            dayOfMonth: 1,
            expectedAmount: null,
            currency: 'EUR',
            isActive: true,
            category: null,
            account: null,
            dismissedCount: 0,
            nextCharges: [],
          },
        ],
      },
      'GET /accounts': { body: [] },
      'GET /categories/flat': { body: [] },
    });
    renderWithClient(
      <MemoryRouter>
        <RecurringPage me={{ ...ME, readOnly: true }} />
      </MemoryRouter>,
      { ...ME, readOnly: true },
    );
    expect(await screen.findByText('Renda de teste')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Nova recorrência' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Pausar|Reativar/ })).toBeNull();
  });
});
