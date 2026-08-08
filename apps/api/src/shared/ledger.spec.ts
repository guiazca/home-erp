import { describe, it, expect } from 'vitest';
import { add, splitIntoInstallments, toDecimal } from './money';
import { formatIso, resolveStatementCycle, installmentDueDates, parseIso } from './dates';

/**
 * Propriedades do livro-razão.
 *
 * Estes testes não verificam implementação — verificam invariantes que, se
 * quebrarem, produzem números errados sem qualquer erro visível.
 */
describe('invariantes do livro-razão', () => {
  describe('partida dobrada', () => {
    const isBalanced = (postings: Array<{ amount: string; currency: string }>): boolean => {
      const byCurrency = new Map<string, string[]>();
      for (const p of postings) {
        const list = byCurrency.get(p.currency) ?? [];
        list.push(p.amount);
        byCurrency.set(p.currency, list);
      }
      for (const [, amounts] of byCurrency) {
        if (!add(...amounts).isZero()) return false;
      }
      return true;
    };

    it('despesa equilibra conta contra categoria', () => {
      expect(
        isBalanced([
          { amount: '-127.45', currency: 'EUR' },
          { amount: '127.45', currency: 'EUR' },
        ]),
      ).toBe(true);
    });

    it('transferência equilibra entre duas contas', () => {
      expect(
        isBalanced([
          { amount: '-500.00', currency: 'EUR' },
          { amount: '500.00', currency: 'EUR' },
        ]),
      ).toBe(true);
    });

    it('transferência internacional equilibra por moeda, não no total', () => {
      // EUR fecha com EUR, BRL fecha com BRL. Somar as duas não teria
      // significado — e é exatamente por isso que a verificação é por moeda.
      const postings = [
        { amount: '-1000.00', currency: 'EUR' },
        { amount: '1000.00', currency: 'EUR' },
        { amount: '6180.00', currency: 'BRL' },
        { amount: '-6180.00', currency: 'BRL' },
      ];
      expect(isBalanced(postings)).toBe(true);
    });

    it('deteta desequilíbrio de um cêntimo', () => {
      expect(
        isBalanced([
          { amount: '-127.45', currency: 'EUR' },
          { amount: '127.46', currency: 'EUR' },
        ]),
      ).toBe(false);
    });

    it('deteta desequilíbrio numa só das moedas', () => {
      expect(
        isBalanced([
          { amount: '-1000.00', currency: 'EUR' },
          { amount: '1000.00', currency: 'EUR' },
          { amount: '6180.00', currency: 'BRL' },
          { amount: '-6179.00', currency: 'BRL' },
        ]),
      ).toBe(false);
    });
  });

  describe('propriedade: soma das parcelas é sempre o total', () => {
    // Property-based leve: varre uma gama alargada em vez de alguns exemplos.
    // Todos os pares aqui têm cêntimos suficientes para o número de parcelas;
    // os casos impossíveis são testados à parte.
    const amounts = ['1.00', '99.99', '100.00', '1000.00', '6000.00', '12345.67'];
    const counts = [1, 2, 3, 6, 7, 10, 12, 24, 36];

    for (const total of amounts) {
      for (const count of counts) {
        it(`${total} em ${count}x soma exatamente ${total}`, () => {
          const parts = splitIntoInstallments(total, count, 'EUR');
          expect(parts).toHaveLength(count);
          expect(add(...parts).toFixed(2)).toBe(toDecimal(total).toFixed(2));
        });
      }
    }

    it('nenhuma parcela é negativa', () => {
      for (const total of amounts) {
        for (const count of counts) {
          const parts = splitIntoInstallments(total, count, 'EUR');
          expect(parts.every((p) => p.greaterThanOrEqualTo(0))).toBe(true);
        }
      }
    });

    it('a diferença entre parcelas nunca excede um cêntimo', () => {
      for (const total of amounts) {
        for (const count of counts) {
          const parts = splitIntoInstallments(total, count, 'EUR');
          const min = parts.reduce((a, b) => (a.lessThan(b) ? a : b));
          const max = parts.reduce((a, b) => (a.greaterThan(b) ? a : b));
          expect(max.minus(min).lessThanOrEqualTo(toDecimal('0.01'))).toBe(true);
        }
      }
    });

    it('nenhuma parcela é zero', () => {
      for (const total of amounts) {
        for (const count of counts) {
          const parts = splitIntoInstallments(total, count, 'EUR');
          expect(parts.every((p) => p.greaterThan(0))).toBe(true);
        }
      }
    });

    it('recusa dividir quando não há cêntimos que cheguem', () => {
      // 0,03 em 24 parcelas daria 23 parcelas de zero — e uma linha de valor
      // zero é recusada pela base de dados. Falhar aqui, com mensagem, é melhor
      // do que falhar lá, com uma violação de constraint.
      expect(() => splitIntoInstallments('0.03', 24, 'EUR')).toThrow(/parcelas/);
      expect(() => splitIntoInstallments('0.01', 10, 'EUR')).toThrow();
      expect(() => splitIntoInstallments('0.99', 100, 'EUR')).toThrow();
    });

    it('aceita o limite exato de uma unidade mínima por parcela', () => {
      const parts = splitIntoInstallments('0.03', 3, 'EUR');
      expect(parts.map((p) => p.toFixed(2))).toEqual(['0.01', '0.01', '0.01']);
    });

    it('distribui o resíduo pelas últimas parcelas, não numa só', () => {
      const parts = splitIntoInstallments('100.00', 7, 'EUR');
      expect(parts.map((p) => p.toFixed(2))).toEqual([
        '14.28',
        '14.28',
        '14.28',
        '14.29',
        '14.29',
        '14.29',
        '14.29',
      ]);
      expect(add(...parts).toFixed(2)).toBe('100.00');
    });
  });

  describe('propriedade: uma compra cai sempre exatamente numa fatura', () => {
    it('cobre todos os dias de um ano sem lacunas nem sobreposições', () => {
      const closingDay = 25;
      const dueDay = 8;
      const seen = new Set<string>();

      for (let month = 1; month <= 12; month++) {
        const days = new Date(Date.UTC(2026, month, 0)).getUTCDate();
        for (let day = 1; day <= days; day++) {
          const purchase = parseIso(
            `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
          );
          const cycle = resolveStatementCycle(purchase, closingDay, dueDay);

          // A compra tem de cair dentro do período da fatura resolvida.
          expect(purchase.getTime()).toBeGreaterThanOrEqual(cycle.periodStart.getTime());
          expect(purchase.getTime()).toBeLessThanOrEqual(cycle.periodEnd.getTime());

          // O vencimento é sempre posterior ao fecho.
          expect(cycle.dueDate.getTime()).toBeGreaterThan(cycle.closingDate.getTime());

          seen.add(formatIso(cycle.closingDate));
        }
      }

      // Um ano de compras produz faturas em 13 fechos distintos: os 12 meses de
      // 2026 mais janeiro de 2027, para as compras após 25 de dezembro.
      expect(seen.size).toBe(13);
    });

    it('trata fecho a 31 em todos os meses sem falhar', () => {
      for (let month = 1; month <= 12; month++) {
        const purchase = parseIso(`2026-${String(month).padStart(2, '0')}-15`);
        const cycle = resolveStatementCycle(purchase, 31, 10);
        expect(cycle.closingDate).toBeInstanceOf(Date);
        expect(Number.isNaN(cycle.closingDate.getTime())).toBe(false);
      }
    });
  });

  describe('propriedade: as parcelas nunca recuam no tempo', () => {
    it('cada vencimento é posterior ao anterior', () => {
      for (const startDay of [1, 15, 28, 29, 30, 31]) {
        const first = parseIso(`2026-01-${String(startDay).padStart(2, '0')}`);
        const dates = installmentDueDates(first, 24, 'MONTHLY');
        for (let i = 1; i < dates.length; i++) {
          expect(dates[i]!.getTime()).toBeGreaterThan(dates[i - 1]!.getTime());
        }
      }
    });
  });
});
