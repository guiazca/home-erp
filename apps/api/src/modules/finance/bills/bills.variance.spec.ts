import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { BillsService, alertTypeFor } from './bills.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const HH = '00000000-0000-4000-8000-00000000000a';
const CUR = '00000000-0000-4000-8000-0000000000c1';
const PREV = '00000000-0000-4000-8000-0000000000p1';

const D = (v: string) => new Prisma.Decimal(v);

type Line = {
  description: string;
  lineType: string;
  amount: string;
  quantity?: string | null;
  unit?: string | null;
  unitPrice?: string | null;
};

function bill(id: string, total: string, consumption: string | null, lines: Line[]) {
  return {
    id,
    householdId: HH,
    providerId: 'prov1',
    contractId: 'ctr1',
    currency: 'EUR',
    periodStart: new Date('2026-10-01T00:00:00Z'),
    periodEnd: new Date('2026-10-31T00:00:00Z'),
    totalAmount: D(total),
    consumption: consumption === null ? null : D(consumption),
    consumptionUnit: consumption === null ? null : 'kWh',
    provider: { name: 'Fornecedor Fictício' },
    lines: lines.map((l) => ({
      description: l.description,
      lineType: l.lineType,
      amount: D(l.amount),
      quantity: l.quantity ? D(l.quantity) : null,
      unit: l.unit ?? null,
      unitPrice: l.unitPrice ? D(l.unitPrice) : null,
    })),
  };
}

function build(current: ReturnType<typeof bill>, previous: ReturnType<typeof bill>) {
  // The previous bill is the one before this period: an explicit previous bill must end before the current one (FIN-78).
  const earlier = { ...previous, periodEnd: new Date('2026-09-30T00:00:00Z') };
  const findFirst = vi.fn(({ where }: { where: { id: string } }) => Promise.resolve(where.id === CUR ? current : earlier));
  const prisma = { bill: { findFirst } };
  return new BillsService(prisma as unknown as PrismaService);
}

describe('variância de faturas: decomposição (#148)', () => {
  it('um encargo pontual (OTHER) não passa por aumento de tarifa', async () => {
    // Duas faturas de 300 kWh a 0,20 €/kWh. A segunda tem um encargo pontual de 25 €.
    const previous = bill(PREV, '60', '300', [{ description: 'Energia', lineType: 'ENERGY', amount: '60' }]);
    const current = bill(CUR, '85', '300', [
      { description: 'Energia', lineType: 'ENERGY', amount: '60' },
      { description: 'Encargo pontual', lineType: 'OTHER', amount: '25' },
    ]);
    const service = build(current, previous);

    const c = await service.compareBills(HH, CUR, PREV);

    expect(D(c.priceEffect!).toFixed(6)).toBe('0.000000');
    expect(D(c.consumptionEffect!).toFixed(6)).toBe('0.000000');
    expect(D(c.unexplained!).toFixed(6)).toBe('25.000000');
  });

  it('sem leituras de consumo, a causa não é atribuída a consumo nem a preço', async () => {
    const previous = bill(PREV, '60', null, [{ description: 'Energia', lineType: 'ENERGY', amount: '60' }]);
    const current = bill(CUR, '85', null, [{ description: 'Energia', lineType: 'ENERGY', amount: '85' }]);
    const service = build(current, previous);

    const c = await service.compareBills(HH, CUR, PREV);

    expect(c.consumptionEffect).toBeNull();
    expect(c.priceEffect).toBeNull();
  });
});

describe('variance against a previous bill of zero (FIN-043)', () => {
  it('raises an alert without a percentage', async () => {
    const previous = bill(PREV, '0', null, []);
    const current = bill(CUR, '40', null, []);
    const tx = {
      $queryRaw: vi.fn(() => Promise.resolve([])),
      discrepancy: { count: vi.fn(() => Promise.resolve(0)), create: vi.fn((_: unknown) => Promise.resolve({})) },
      reviewItem: { create: vi.fn(() => Promise.resolve({})) },
    };
    const prisma = {
      bill: {
        findFirst: vi.fn(({ where }: { where: { id?: string } }) => Promise.resolve(where.id === CUR ? current : previous)),
        findFirstOrThrow: vi.fn(() => Promise.resolve(current)),
      },
      $transaction: (run: (client: typeof tx) => unknown) => Promise.resolve(run(tx)),
    };
    const service = new BillsService(prisma as unknown as PrismaService);
    await expect(service.analyseBill(HH, CUR)).resolves.toEqual({ discrepancies: 1 });
    expect(tx.discrepancy.create.mock.calls[0]![0]).toMatchObject({ data: { deltaPercent: null, severity: 'HIGH' } });
  });
});

describe('classificação da alerta de variância (#148)', () => {
  it('sem leituras, uma subida é de causa desconhecida, nunca de consumo', () => {
    expect(alertTypeFor({ increased: true, taxEffect: '0', consumptionEffect: null, priceEffect: null })).toBe('AMOUNT_INCREASE');
  });

  it('uma subida que nem consumo nem preço explicam é de causa desconhecida', () => {
    expect(alertTypeFor({ increased: true, taxEffect: '0', consumptionEffect: '0', priceEffect: '0' })).toBe('AMOUNT_INCREASE');
  });

  it('um preço que sobe mais do que o consumo é aumento de tarifa', () => {
    expect(alertTypeFor({ increased: true, taxEffect: '0', consumptionEffect: '5', priceEffect: '20' })).toBe('TARIFF_INCREASE');
  });

  it('um consumo que sobe e explica a variação é aumento de consumo', () => {
    expect(alertTypeFor({ increased: true, taxEffect: '0', consumptionEffect: '20', priceEffect: '0' })).toBe('CONSUMPTION_INCREASE');
  });

  it('uma descida é sempre redução', () => {
    expect(alertTypeFor({ increased: false, taxEffect: '0', consumptionEffect: '-5', priceEffect: '-20' })).toBe('AMOUNT_DECREASE');
  });
});

describe('texto da variância em português (formatação dos números)', () => {
  it('escreve montantes com vírgula decimal e sem o código decimal do motor', async () => {
    // 95,80 € com 271 kWh passam a 119,30 € com 289 kWh: subida de 23,50 € (24,5%).
    const previous = bill(PREV, '95.80', '271', [{ description: 'Energia', lineType: 'ENERGY', amount: '95.80' }]);
    const current = bill(CUR, '119.30', '289', [{ description: 'Energia', lineType: 'ENERGY', amount: '119.30' }]);
    const service = build(current, previous);

    const c = await service.compareBills(HH, CUR, PREV);

    expect(c.narrative).toContain('subiu 23,50 EUR (24,5%)');
    expect(c.narrative).toMatch(/\d+,\d pontos/);
    expect(c.narrative).not.toMatch(/\d\.\d/);
    expect(c.narrative).not.toContain('000000');
  });
});
