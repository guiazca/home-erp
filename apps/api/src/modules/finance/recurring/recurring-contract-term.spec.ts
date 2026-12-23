import { Prisma } from '@prisma/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecurringService } from './recurring.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * Caso de aceitação 3 do #2: um seguro de 30 €/mês com prazo de 24 meses gera
 * apenas os períodos contratados, atravessa a viragem do ano e para no fim do
 * contrato. Dados fictícios.
 */
function build(rule: Record<string, unknown>) {
  const base = {
    id: 'r1',
    householdId: 'h',
    name: 'Seguro fictício',
    frequency: 'MONTHLY',
    currency: 'EUR',
    accountId: null,
    categoryId: null,
    expectedAmount: new Prisma.Decimal('30'),
    dayOfMonth: 1,
    isActive: true,
    startDate: new Date('2026-11-01'),
    endDate: null,
    ...rule,
  };
  const createMany = vi.fn((_a: { data: Array<{ dueDate: Date }> }) => Promise.resolve({ count: 0 }));
  const tx = {
    $queryRaw: vi.fn(() => Promise.resolve([])),
    household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
    recurringRule: { findFirst: vi.fn(() => Promise.resolve({ ...base })) },
    expectedCharge: {
      findMany: vi.fn(() => Promise.resolve([] as Array<{ dueDate: Date }>)),
      createMany,
    },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  return { service: new RecurringService(prisma as unknown as PrismaService), createMany };
}

/** Datas (AAAA-MM-DD) das cobranças que a geração tentou gravar. */
function generatedDates(createMany: ReturnType<typeof build>['createMany']): string[] {
  const calls = createMany.mock.calls as unknown as Array<[{ data: Array<{ dueDate: Date }> }]>;
  return (calls[0]?.[0].data ?? []).map((row) => row.dueDate.toISOString().slice(0, 10));
}

describe('geração de cobranças com prazo contratado', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-22T10:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('seguro de 24 meses (nov/2026 a out/2028): gera só os períodos por vencer do prazo, com a viragem do ano', async () => {
    const { service, createMany } = build({ endDate: new Date('2028-10-31') });

    await service.generateCharges('h', 'r1', 60);

    const dates = generatedDates(createMany);
    // Hoje é 22/12/2026: o dia 1 de nov e de dez já passaram. De jan/2027 a out/2028 são 22 períodos.
    expect(dates).toHaveLength(22);
    expect(dates[0]).toBe('2027-01-01');
    expect(dates).toContain('2027-01-01');
    expect(dates.at(-1)).toBe('2028-10-01');
    expect(dates.every((d) => d <= '2028-10-31')).toBe(true);
  });

  it('prazo que acaba a meio do mês: a cobrança de 25 de dezembro entra e a de 25 de janeiro não', async () => {
    const { service, createMany } = build({ dayOfMonth: 25, endDate: new Date('2027-01-15') });

    await service.generateCharges('h', 'r1', 6);

    expect(generatedDates(createMany)).toEqual(['2026-12-25']);
  });

  it('contrato já terminado: não grava nenhuma cobrança', async () => {
    const { service, createMany } = build({ endDate: new Date('2026-11-30') });

    await service.generateCharges('h', 'r1', 6);

    expect(createMany).not.toHaveBeenCalled();
  });

  it('sem data de fim (mensalidade permanente): continua a gerar as ocorrências pedidas', async () => {
    const { service, createMany } = build({ endDate: null });

    await service.generateCharges('h', 'r1', 3);

    expect(generatedDates(createMany)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01']);
  });
});
