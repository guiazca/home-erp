// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { CategoryTable } from './CategoryTable';
import type { CategoryTotal } from '../lib/api';

afterEach(() => cleanup());

const money = (v: string) => `${v} EUR`;

describe('CategoryTable: no categories means no table at all', () => {
  it('renders nothing when there are no rows', () => {
    const { container } = render(<CategoryTable caption="Despesas por categoria" rows={[]} money={money} />);

    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('CategoryTable: each category shows gross, refunds and net as money', () => {
  it('shows the amounts of each category with the money formatter', () => {
    const rows: CategoryTotal[] = [
      { categoryId: 'c1', name: 'Alimentação Fictícia', total: '80.00', gross: '100.00', refunds: '20.00' },
    ];
    render(<CategoryTable caption="Despesas por categoria" rows={rows} money={money} />);

    const table = screen.getByRole('table', { name: 'Despesas por categoria' });
    const row = within(table).getByText('Alimentação Fictícia').closest('tr')!;
    expect(row.textContent).toContain('100.00 EUR');
    expect(row.textContent).toContain('20.00 EUR');
    expect(row.textContent).toContain('80.00 EUR');
  });
});
