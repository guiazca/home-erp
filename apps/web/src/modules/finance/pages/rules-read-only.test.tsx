// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { RulesPage } from './RulesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';
import type { Me } from '../../../lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const READER: Me = { ...ME, role: 'VIEWER', readOnly: true };

const rule = {
  id: 'r1',
  pattern: 'SUPERMERCADO FICTÍCIO',
  matchType: 'CONTAINS',
  isActive: true,
  categoryId: 'k1',
  category: { id: 'k1', path: 'Casa / Compras', name: 'Compras' },
};

const open = (me: Me) => {
  mockApi({
    'GET /finance/categorization/rules': { body: [rule] },
    'GET /finance/categories/flat': { body: [{ id: 'k1', name: 'Compras', type: 'EXPENSE', parentId: 'p', path: 'Casa / Compras' }] },
  });
  renderWithClient(<RulesPage me={me} />);
};

describe('categorization rules for a read-only member (UI-RO-01, #152)', () => {
  it('lists the rules but offers no create, toggle or delete actions', async () => {
    open(READER);
    expect(await screen.findByText(/SUPERMERCADO FICTÍCIO/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Criar regra' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desativar' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Apagar a regra/ })).toBeNull();
  });

  it('a member with write access still sees the actions', async () => {
    open(ME);
    expect(await screen.findByText(/SUPERMERCADO FICTÍCIO/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Criar regra' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Desativar' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Apagar a regra/ })).toBeTruthy();
  });
});
