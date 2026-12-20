import { describe, expect, it } from 'vitest';
import { projectBudgetStatus, projectTotals } from './projections';

describe('orçamentos: só os campos decididos saem para a conversa', () => {
  it('um campo novo ou um identificador interno da API não chega ao cliente', () => {
    const raw = {
      exists: true,
      period: { from: '2026-12-01', to: '2026-12-31' },
      currencies: ['EUR'],
      householdId: 'house-1',
      budgetId: 'budget-1',
      byCurrency: [
        {
          currency: 'EUR',
          lines: [{ categoryId: 'cat-1', categoryName: 'Casa', planned: '100.00', spent: '10.00', internalNote: 'x' }],
          totals: { planned: '100.00', spent: '10.00', debugCounter: 3 },
          futureField: true,
        },
      ],
      futureTopLevel: 'x',
    };
    const out = projectBudgetStatus(raw) as Record<string, unknown>;
    expect(Object.keys(out).sort()).toEqual(['byCurrency', 'currencies', 'exists', 'period']);
    const first = (out.byCurrency as Array<Record<string, unknown>>)[0]!;
    expect(Object.keys(first).sort()).toEqual(['currency', 'lines', 'totals']);
    expect((first.lines as Array<Record<string, unknown>>)[0]).toMatchObject({ categoryName: 'Casa', planned: '100.00', spent: '10.00' });
    expect((first.lines as Array<Record<string, unknown>>)[0]).not.toHaveProperty('internalNote');
    expect(first.totals).not.toHaveProperty('debugCounter');
    expect(JSON.stringify(out)).not.toMatch(/house-1|budget-1|futureField|futureTopLevel/);
  });

  it('um campo em falta fica em falta: nunca é inventado', () => {
    const out = projectBudgetStatus({ exists: false }) as Record<string, unknown>;
    expect(out).toEqual({ exists: false });
  });
});

describe('totais por moeda', () => {
  it('só códigos de moeda de três letras com valores em texto', () => {
    expect(projectTotals({ EUR: '10.00', USD: '2.00', 'x-evil': '1', BRL: 5, householdId: 'h' })).toEqual({ EUR: '10.00', USD: '2.00' });
  });
});
