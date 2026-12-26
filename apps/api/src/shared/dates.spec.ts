import { describe, it, expect } from 'vitest';
import {
  addMonths,
  cycleClosingIn,
  daysInMonth,
  formatIso,
  installmentCycles,
  installmentDueDates,
  parseIso,
  resolveDayInMonth,
  resolveStatementCycle,
} from './dates';

describe('dates', () => {
  describe('daysInMonth', () => {
    it('conhece os meses normais', () => {
      expect(daysInMonth(2026, 1)).toBe(31);
      expect(daysInMonth(2026, 4)).toBe(30);
    });

    it('trata fevereiro em ano comum', () => {
      expect(daysInMonth(2026, 2)).toBe(28);
    });

    it('trata fevereiro em ano bissexto', () => {
      expect(daysInMonth(2028, 2)).toBe(29);
      expect(daysInMonth(2000, 2)).toBe(29);
      expect(daysInMonth(1900, 2)).toBe(28);
    });
  });

  describe('resolveDayInMonth', () => {
    it('resolve o dia 31 em fevereiro para o último dia', () => {
      expect(formatIso(resolveDayInMonth(2026, 2, 31))).toBe('2026-02-28');
      expect(formatIso(resolveDayInMonth(2028, 2, 31))).toBe('2028-02-29');
    });

    it('resolve o dia 31 num mês de 30 dias', () => {
      expect(formatIso(resolveDayInMonth(2026, 4, 31))).toBe('2026-04-30');
    });

    it('mantém dias válidos', () => {
      expect(formatIso(resolveDayInMonth(2026, 3, 15))).toBe('2026-03-15');
    });
  });

  describe('addMonths', () => {
    it('avança meses simples', () => {
      expect(formatIso(addMonths(parseIso('2026-01-15'), 1))).toBe('2026-02-15');
    });

    it('atravessa a mudança de ano', () => {
      expect(formatIso(addMonths(parseIso('2026-11-15'), 3))).toBe('2027-02-15');
    });

    it('recua meses', () => {
      expect(formatIso(addMonths(parseIso('2026-01-15'), -2))).toBe('2025-11-15');
    });

    it('não transborda ao passar de 31 para um mês curto', () => {
      // O erro clássico seria 2026-01-31 + 1 mês = 2026-03-03.
      expect(formatIso(addMonths(parseIso('2026-01-31'), 1))).toBe('2026-02-28');
    });
  });

  // FIN-99: in short months the due day can land on the closing day, or before it.
  describe('vencimento sempre posterior ao fecho (FIN-99)', () => {
    it('passa para o mês seguinte quando o dia resolvido coincide com o fecho', () => {
      // Closing 30, due 31: in April both resolve to 30 April.
      const c = cycleClosingIn(2026, 4, 30, 31);
      expect(formatIso(c.closingDate)).toBe('2026-04-30');
      expect(formatIso(c.dueDate)).toBe('2026-05-31');
    });

    it('vencimento posterior ao fecho em todos os pares de dias e meses', () => {
      for (let closing = 1; closing <= 31; closing++) {
        for (let due = 1; due <= 31; due++) {
          for (let month = 1; month <= 12; month++) {
            const c = cycleClosingIn(2026, month, closing, due);
            expect(c.dueDate.getTime(), `closing ${closing} due ${due} month ${month}`).toBeGreaterThan(c.closingDate.getTime());
          }
        }
      }
    });
  });

  describe('resolveStatementCycle', () => {
    it('aloca compra antes do fecho à fatura do mês', () => {
      const c = resolveStatementCycle(parseIso('2026-08-10'), 25, 8);
      expect(formatIso(c.closingDate)).toBe('2026-08-25');
      expect(formatIso(c.dueDate)).toBe('2026-09-08');
    });

    it('aloca compra no próprio dia do fecho à fatura desse mês', () => {
      const c = resolveStatementCycle(parseIso('2026-08-25'), 25, 8);
      expect(formatIso(c.closingDate)).toBe('2026-08-25');
    });

    it('aloca compra depois do fecho à fatura seguinte', () => {
      const c = resolveStatementCycle(parseIso('2026-08-26'), 25, 8);
      expect(formatIso(c.closingDate)).toBe('2026-09-25');
      expect(formatIso(c.dueDate)).toBe('2026-10-08');
    });

    it('mantém vencimento no mesmo mês quando é posterior ao fecho', () => {
      const c = resolveStatementCycle(parseIso('2026-08-05'), 10, 20);
      expect(formatIso(c.closingDate)).toBe('2026-08-10');
      expect(formatIso(c.dueDate)).toBe('2026-08-20');
    });

    it('define o período a começar no dia seguinte ao fecho anterior', () => {
      const c = resolveStatementCycle(parseIso('2026-08-10'), 25, 8);
      expect(formatIso(c.periodStart)).toBe('2026-07-26');
      expect(formatIso(c.periodEnd)).toBe('2026-08-25');
    });

    it('trata fecho a 31 em fevereiro', () => {
      const c = resolveStatementCycle(parseIso('2026-02-15'), 31, 10);
      expect(formatIso(c.closingDate)).toBe('2026-02-28');
    });

    it('atravessa a mudança de ano', () => {
      const c = resolveStatementCycle(parseIso('2026-12-28'), 25, 8);
      expect(formatIso(c.closingDate)).toBe('2027-01-25');
      expect(formatIso(c.dueDate)).toBe('2027-02-08');
    });

    it('vencimento a 31 em fevereiro resolve para o último dia do mês (sem transbordar)', () => {
      const c = resolveStatementCycle(parseIso('2026-02-10'), 15, 31);
      expect(formatIso(c.closingDate)).toBe('2026-02-15');
      expect(formatIso(c.dueDate)).toBe('2026-02-28');
    });

    it('vencimento a 31 num mês de 30 dias resolve para o dia 30', () => {
      const c = resolveStatementCycle(parseIso('2026-04-10'), 15, 31);
      expect(formatIso(c.dueDate)).toBe('2026-04-30');
    });

    it('vencimento a 29 em fevereiro de ano comum resolve para 28', () => {
      const c = resolveStatementCycle(parseIso('2027-01-20'), 10, 29);
      expect(formatIso(c.closingDate)).toBe('2027-02-10');
      expect(formatIso(c.dueDate)).toBe('2027-02-28');
    });

    it('vencimento a 29 em fevereiro de ano bissexto mantém o dia 29', () => {
      const c = resolveStatementCycle(parseIso('2028-01-20'), 10, 29);
      expect(formatIso(c.dueDate)).toBe('2028-02-29');
    });
  });

  describe('installmentDueDates', () => {
    it('gera parcelas mensais', () => {
      const dates = installmentDueDates(parseIso('2026-09-10'), 3);
      expect(dates.map(formatIso)).toEqual(['2026-09-10', '2026-10-10', '2026-11-10']);
    });

    it('gera dez parcelas atravessando o ano', () => {
      const dates = installmentDueDates(parseIso('2026-09-10'), 10);
      expect(dates).toHaveLength(10);
      expect(formatIso(dates[9]!)).toBe('2027-06-10');
    });

    it('não transborda quando a primeira parcela é a 31', () => {
      const dates = installmentDueDates(parseIso('2026-01-31'), 3);
      expect(dates.map(formatIso)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    });
  });

  describe('installmentCycles (1.ª parcela no ciclo da compra)', () => {
    const closings = (purchase: string, n: number, cl = 20, due = 28, first?: string) =>
      installmentCycles(parseIso(purchase), n, cl, due, first).map((c) => formatIso(c.closingDate));

    it('compra antes do fecho: 1.ª parcela na fatura que fecha nesse mês', () => {
      expect(closings('2026-11-10', 3)).toEqual(['2026-11-20', '2026-12-20', '2027-01-20']);
    });

    it('compra no próprio dia do fecho: ainda entra na fatura que fecha', () => {
      expect(closings('2026-11-20', 2)).toEqual(['2026-11-20', '2026-12-20']);
    });

    it('compra depois do fecho: 1.ª parcela na fatura do mês seguinte', () => {
      expect(closings('2026-11-25', 2)).toEqual(['2026-12-20', '2027-01-20']);
    });

    it('atravessa a mudança de ano', () => {
      expect(closings('2026-12-25', 2)).toEqual(['2027-01-20', '2027-02-20']);
    });

    it('fecho a 31 resolve para o último dia de cada mês', () => {
      expect(closings('2027-01-31', 3, 31, 10)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    });

    it('vencimento acompanha o ciclo (vence no mês seguinte ao fecho quando dueDay <= closingDay)', () => {
      const [c] = installmentCycles(parseIso('2026-11-10'), 1, 20, 5);
      expect(formatIso(c!.dueDate)).toBe('2026-12-05');
    });

    it('permite ajustar explicitamente o mês da 1.ª fatura', () => {
      expect(closings('2026-11-10', 2, 20, 28, '2026-12')).toEqual(['2026-12-20', '2027-01-20']);
    });

    it('recusa mês de ajuste inválido', () => {
      expect(() => closings('2026-11-10', 1, 20, 28, '2026-13')).toThrow();
    });
  });
});
