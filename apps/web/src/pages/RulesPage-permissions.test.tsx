// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RulesPage } from './RulesPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Issue #152 (UI-009): a read-only member sees the rules but no control that changes them.
describe('quem só pode ler (issue #152)', () => {
  it('vê as regras, mas não oferece criar, ativar, desativar nem apagar', async () => {
    mockApi({
      'GET /categorization/rules': {
        body: [
          {
            id: 'r1',
            pattern: 'PADARIA',
            matchType: 'CONTAINS',
            isActive: true,
            categoryId: 'c1',
            category: { id: 'c1', path: 'Alimentação › Pão' },
          },
        ],
      },
      'GET /categories/flat': { body: [{ id: 'c1', parentId: 'p1', path: 'Alimentação › Pão', type: 'EXPENSE' }] },
    });
    renderWithClient(<RulesPage me={{ ...ME, readOnly: true }} />, { ...ME, readOnly: true });
    expect(await screen.findByText('«PADARIA»')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar regra' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desativar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Apagar a regra/ })).toBeNull();
  });
});
