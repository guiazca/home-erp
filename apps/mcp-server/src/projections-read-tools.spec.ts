import { describe, expect, it } from 'vitest';
import { projectAssets, projectCalendar, projectPortfolios, projectRecurring } from './projections';

describe('projeções das ferramentas de leitura novas (#65)', () => {
  it('o calendário não leva a pessoa nem a ligação interna', () => {
    const out = projectCalendar({
      from: '2026-12-01',
      to: '2026-12-31',
      today: '2026-12-17',
      timezone: 'Europe/Lisbon',
      totalsByCurrency: { EUR: '10.00' },
      events: [
        {
          id: 'e1',
          source: 'BILL',
          date: '2026-12-20',
          title: 'Luz',
          detail: null,
          status: 'OPEN',
          direction: 'OUT',
          amount: '10.00',
          outstanding: '10.00',
          currency: 'EUR',
          countsInTotal: true,
          personId: 'p1',
          link: '/faturas/1',
          manual: undefined,
        },
      ],
    });
    expect(out).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      today: '2026-12-17',
      timezone: 'Europe/Lisbon',
      totalsByCurrency: { EUR: '10.00' },
      events: [
        {
          id: 'e1',
          source: 'BILL',
          date: '2026-12-20',
          title: 'Luz',
          detail: null,
          status: 'OPEN',
          direction: 'OUT',
          amount: '10.00',
          outstanding: '10.00',
          currency: 'EUR',
          countsInTotal: true,
        },
      ],
    });
  });

  it('as regras recorrentes levam só as próximas cobranças mínimas', () => {
    const [rule] = projectRecurring([
      {
        id: 'r1',
        name: 'Renda',
        expectedAmount: '500.00',
        dismissedCount: 0,
        responsiblePersonId: 'p1',
        nextCharges: [{ id: 'c1', dueDate: '2027-01-05', expectedAmount: '500.00', status: 'EXPECTED', extra: 'x' }],
      },
    ]);
    expect(rule).not.toHaveProperty('responsiblePersonId');
    expect(rule!.nextCharges).toEqual([{ id: 'c1', dueDate: '2027-01-05', expectedAmount: '500.00', status: 'EXPECTED' }]);
  });

  it('as carteiras não levam o titular', () => {
    const [p] = projectPortfolios([
      {
        id: 'pf1',
        name: 'Principal',
        currency: 'BRL',
        status: 'ACTIVE',
        holderPersonId: 'p1',
        institution: { id: 'i1', name: 'Corretora', country: 'BR' },
      },
    ]);
    expect(p).toEqual({ id: 'pf1', name: 'Principal', currency: 'BRL', status: 'ACTIVE', institution: { id: 'i1', name: 'Corretora' } });
  });

  it('os ativos saem só com os campos de identificação', () => {
    const [a] = projectAssets([
      {
        id: 'a1',
        assetClass: 'ACAO',
        code: 'PETR4',
        name: 'Petrobras',
        currency: 'BRL',
        issuer: null,
        maturityDate: null,
        indexer: null,
        rateNote: null,
        status: 'ACTIVE',
        createdBy: 'u1',
      },
    ]);
    expect(a).not.toHaveProperty('createdBy');
    expect(a!.code).toBe('PETR4');
  });
});
