import { describe, expect, it, vi } from 'vitest';
import { ImportsService } from './imports.service';
import { reasonText } from './reason';
import { refusalMessage } from '../../../shared/error-catalog';

// Entirely synthetic statement.
const BB = [
  'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento',
  '01/10/2026,Saldo Anterior,,0,"1.000,00",',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-100,00",Saída',
  '02/10/2026,Pix - Enviado,LOJA EXEMPLO,112,"-100,00",Saída',
  '03/10/2026,Rendimentos,BB RENDE FACIL,0,"0,50",Entrada',
  '03/10/2026,Saldo do dia,,0,"800,50",',
  '03/10/2026,S A L D O,,0,"800,50",',
].join('\n');

// A mapping the screen would send for an unknown layout; the server must ignore it.
const WRONG_MAPPING = { date: 'x', description: 'y', amount: 'z' };

function build(currency: string) {
  const created: Array<{ data: { parsedAmount: unknown; lineNumber: number } }> = [];
  const tx = {
    fileObject: { create: vi.fn() },
    importBatch: { create: vi.fn() },
    // Bulk writes: each row is one element of `data` (IMP-R03).
    importedRecord: {
      createMany: vi.fn((arg: { data: Array<(typeof created)[number]['data']> }) => created.push(...arg.data.map((data) => ({ data })))),
    },
  };
  const prisma = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'acc1', currency, status: 'ACTIVE' })) },
    importBatch: { findFirst: vi.fn(() => Promise.resolve(null)), update: vi.fn() },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<void>) => fn(tx)),
  };
  const service = new ImportsService(prisma as never, {} as never, { put: vi.fn(), delete: vi.fn() } as never, {} as never, {} as never);
  vi.spyOn(service as unknown as { buildPreview: (...args: unknown[]) => Promise<unknown> }, 'buildPreview').mockResolvedValue([]);
  return { service, created };
}

const input = (content: string) => ({
  accountId: 'acc1',
  filename: 'extrato.csv',
  content,
  mapping: WRONG_MAPPING,
});

async function refusalAsync(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

describe('ImportsService.createBatch with Brazilian statements', () => {
  it('detects the bank, ignores the sent mapping and stores only movements', async () => {
    const { service, created } = build('BRL');
    const result = await service.createBatch('h1', input(BB));
    expect(result.detectedBank).toEqual({ code: 'BANCO_DO_BRASIL', label: 'Banco do Brasil' });
    expect(result.warnings).toEqual([]);
    expect(created.map((c) => String(c.data.parsedAmount))).toEqual(['-100', '-100', '0.5']);
  });

  it('refuses a statement in reais for an account in euros, storing nothing', async () => {
    const { service, created } = build('EUR');
    expect(await refusalAsync(() => service.createBatch('h1', input(BB)))).toMatch(/moedas diferentes nunca se somam/);
    expect(created).toHaveLength(0);
  });

  it('warns when balances do not match the movements', async () => {
    const { service } = build('BRL');
    const result = await service.createBatch('h1', input(BB.replace('"800,50",\n03/10/2026,S A', '"801,50",\n03/10/2026,S A')));
    expect(result.warnings.map(reasonText).join(' ')).toContain('não batem');
  });

  it('reports no bank for generic files', async () => {
    const { service } = build('EUR');
    const result = await service.createBatch('h1', {
      accountId: 'acc1',
      filename: 'x.csv',
      content: 'date,description,amount\n2026-11-01,Shop,-5.00\n',
      mapping: { date: 'date', description: 'description', amount: 'amount' },
    });
    expect(result.detectedBank).toBeNull();
  });
});
