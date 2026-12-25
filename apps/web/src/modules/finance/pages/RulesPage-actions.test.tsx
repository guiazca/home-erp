// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { RulesPage } from './RulesPage';
import { ME, mockApi, renderWithClient, type FetchCall } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const rule = (overrides: Partial<{ id: string; pattern: string; isActive: boolean }> = {}) => ({
  id: 'r1',
  pattern: 'SUPERMERCADO FICTÍCIO',
  matchType: 'CONTAINS',
  isActive: true,
  categoryId: 'k1',
  category: { id: 'k1', path: 'Casa / Compras', name: 'Compras' },
  ...overrides,
});

const categories = { body: [{ id: 'k1', name: 'Compras', type: 'EXPENSE', parentId: 'p', path: 'Casa / Compras' }] };

const sent = (calls: FetchCall[], method: string, path: string) => calls.filter((c) => c.method === method && c.path === path);

describe('creating a categorization rule', () => {
  it('posts the pattern, match type and category, then clears the text field', async () => {
    const calls = mockApi({
      'GET /finance/categorization/rules': { body: [rule()] },
      'GET /finance/categories/flat': categories,
      'POST /finance/categorization/rules': { status: 201, body: rule({ id: 'r2', pattern: 'MERCADO FICTÍCIO' }) },
    });
    renderWithClient(<RulesPage me={ME} />);
    await screen.findByText(/SUPERMERCADO FICTÍCIO/);

    fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'MERCADO FICTÍCIO' } });
    fireEvent.change(screen.getByLabelText('Categoria'), { target: { value: 'k1' } });
    fireEvent.submit(screen.getByLabelText('Texto').closest('form')!);

    await waitFor(() => expect(sent(calls, 'POST', '/finance/categorization/rules')).toHaveLength(1));
    expect(sent(calls, 'POST', '/finance/categorization/rules')[0]!.body).toEqual({
      pattern: 'MERCADO FICTÍCIO',
      matchType: 'CONTAINS',
      categoryId: 'k1',
    });
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Texto').value).toBe(''));
    // The category of the saved rule is cleared too, so nothing is left unsaved on the page.
    expect(screen.getByLabelText<HTMLSelectElement>('Categoria').value).toBe('');
  });

  it('shows the server refusal with its detail', async () => {
    mockApi({
      'GET /finance/categorization/rules': { body: [rule()] },
      'GET /finance/categories/flat': categories,
      'POST /finance/categorization/rules': {
        status: 422,
        body: { title: 'Regra inválida', status: 422, detail: 'Regra duplicada fictícia.' },
      },
    });
    renderWithClient(<RulesPage me={ME} />);
    await screen.findByText(/SUPERMERCADO FICTÍCIO/);

    fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'MERCADO FICTÍCIO' } });
    fireEvent.submit(screen.getByLabelText('Texto').closest('form')!);

    expect(await screen.findByText('Regra duplicada fictícia.')).toBeTruthy();
  });
});

describe('enabling and disabling a rule', () => {
  it('disables an active rule with a PATCH that sets isActive to false', async () => {
    const calls = mockApi({
      'GET /finance/categorization/rules': { body: [rule()] },
      'GET /finance/categories/flat': categories,
      'PATCH /finance/categorization/rules/r1': { body: rule({ isActive: false }) },
    });
    renderWithClient(<RulesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar' }));

    await waitFor(() => expect(sent(calls, 'PATCH', '/finance/categorization/rules/r1')).toHaveLength(1));
    expect(sent(calls, 'PATCH', '/finance/categorization/rules/r1')[0]!.body).toEqual({ isActive: false });
  });

  it('shows an inactive rule as disabled and enables it with isActive true', async () => {
    const calls = mockApi({
      'GET /finance/categorization/rules': { body: [rule({ isActive: false })] },
      'GET /finance/categories/flat': categories,
      'PATCH /finance/categorization/rules/r1': { body: rule() },
    });
    renderWithClient(<RulesPage me={ME} />);

    expect(await screen.findByText('Desativada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ativar' }));

    await waitFor(() => expect(sent(calls, 'PATCH', '/finance/categorization/rules/r1')).toHaveLength(1));
    expect(sent(calls, 'PATCH', '/finance/categorization/rules/r1')[0]!.body).toEqual({ isActive: true });
  });

  it('shows the server refusal of a toggle', async () => {
    mockApi({
      'GET /finance/categorization/rules': { body: [rule()] },
      'GET /finance/categories/flat': categories,
      'PATCH /finance/categorization/rules/r1': { status: 409, body: { title: 'Conflito', status: 409, detail: 'Regra em uso fictícia.' } },
    });
    renderWithClient(<RulesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar' }));

    expect(await screen.findByText('Regra em uso fictícia.')).toBeTruthy();
  });

  it('shows the catalog text of a coded refusal, not the server detail', async () => {
    mockApi({
      'GET /finance/categorization/rules': { body: [rule()] },
      'GET /finance/categories/flat': categories,
      'PATCH /finance/categorization/rules/r1': {
        status: 403,
        body: { title: 'Proibido', status: 403, detail: 'Texto em bruto do servidor.', messageCode: 'AUTH_ACCESS_READ_ONLY' },
      },
    });
    renderWithClient(<RulesPage me={ME} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Desativar' }));

    expect(await screen.findByText('O seu acesso é só de leitura.')).toBeTruthy();
    expect(screen.queryByText('Texto em bruto do servidor.')).toBeNull();
  });
});

describe('the rule list while it cannot be read', () => {
  it('shows neither the table nor the empty state when the rules fail to load', async () => {
    mockApi({
      'GET /finance/categorization/rules': { status: 500, body: { title: 'Falha interna', status: 500 } },
      'GET /finance/categories/flat': categories,
    });
    renderWithClient(<RulesPage me={ME} />);

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Criar regra' })).toBeTruthy());
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByText('Ainda não há regras.')).toBeNull();
  });
});
