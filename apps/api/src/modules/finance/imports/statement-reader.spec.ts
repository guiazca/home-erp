import { describe, expect, it, vi } from 'vitest';
import type { ColumnMapping } from './csv-parser';
import { refusalMessage } from '../../../shared/error-catalog';
import { ImportsService } from './imports.service';
import { reasonText, type Reason } from './reason';

/**
 * Corpus of the QA-001 reader cases, driven through createBatch so it covers
 * what the product stores and reports. Entirely synthetic data.
 */
interface Stored {
  lineNumber: number;
  rawData: Record<string, unknown>;
  parsedDate: Date | null;
  parsedAmount: { toString(): string } | null;
  parsedCurrency: string | null;
  parsedDescription: string | null;
  externalId: string | null;
}

interface Skipped {
  lineNumber: number;
  outcome: 'HEADER' | 'IGNORED' | 'REFUSED' | 'CONTINUATION';
  reason: Reason;
  text: string;
}

async function load(content: string, mapping: Partial<ColumnMapping> = {}, currency = 'EUR') {
  const stored: Stored[] = [];
  const put = vi.fn();
  const tx = {
    fileObject: { create: vi.fn() },
    importBatch: { create: vi.fn() },
    importedRecord: { createMany: vi.fn(({ data }: { data: Stored[] }) => stored.push(...data)) },
  };
  const prisma = {
    financialAccount: { findFirst: vi.fn(() => Promise.resolve({ id: 'acc1', currency, status: 'ACTIVE' })) },
    importBatch: { findFirst: vi.fn(() => Promise.resolve(null)), update: vi.fn() },
    $transaction: vi.fn((fn: (t: typeof tx) => Promise<void>) => fn(tx)),
  };
  const service = new ImportsService(prisma as never, {} as never, { put, delete: vi.fn() } as never, {} as never, {} as never);
  // The preview is not under test: every stored record is echoed with its errors.
  vi.spyOn(service as unknown as { buildPreview: (...args: unknown[]) => Promise<unknown> }, 'buildPreview').mockImplementation(
    (...args: unknown[]) =>
      Promise.resolve((args[3] as Array<{ lineNumber: number; errors: Reason[] }>).map((r) => ({ ...r, verdict: 'NEW' }))),
  );
  const result = (await service.createBatch('h1', {
    accountId: 'acc1',
    filename: 'x.csv',
    content,
    mapping: { date: 'date', description: 'description', amount: 'amount', decimalSeparator: '.', ...mapping },
  })) as unknown as {
    records: Array<{ lineNumber: number; errors: Reason[] }>;
    warnings: Reason[];
    physicalLines: number;
    skippedLines: Skipped[];
  };
  const errorsOf = (line: number) => (result.records.find((r) => r.lineNumber === line)?.errors ?? []).map(reasonText);
  // What the person gets: a line with errors must never be confirmable.
  const rows = stored.map((s) => ({
    line: s.lineNumber,
    date: s.parsedDate?.toISOString().slice(0, 10) ?? null,
    amount: s.parsedAmount?.toString() ?? null,
    ok: errorsOf(s.lineNumber).length === 0,
    description: s.parsedDescription,
  }));
  return { result, stored, rows, put, errorsOf };
}

const good = (r: Awaited<ReturnType<typeof load>>) => r.rows.filter((x) => x.ok).map((x) => [x.line, x.date, x.amount]);
const confirmable = (r: Awaited<ReturnType<typeof load>>) => r.rows.filter((x) => x.date && x.amount);

/** Every physical line is a record or has an outcome and a reason, exactly once. */
function expectClosed(r: Awaited<ReturnType<typeof load>>, physicalLines: number) {
  const all = [...r.stored.map((s) => s.lineNumber), ...r.result.skippedLines.map((s) => s.lineNumber)];
  expect(r.result.physicalLines).toBe(physicalLines);
  expect(all.sort((a, b) => a - b)).toEqual(Array.from({ length: physicalLines }, (_, i) => i + 1));
  expect(r.result.skippedLines.every((s) => s.reason.code.length > 0)).toBe(true);
}

const H = 'date;description;amount';
const BBH = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
const BRH = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)';
const MB = 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo';
const MB_MAP = { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY' as const };

async function refusalAsync(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

async function refusalOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
  } catch (e) {
    return refusalMessage(e as { message: string; getResponse?: () => unknown });
  }
  throw new Error('expected a refusal');
}

describe('CSV structure (IMP-003, TRC-002, TRC-003, TRC-010, TRC-018, IMP-016, IMP-017, TRC-020)', () => {
  it('IMP-003/TRC-002: quotes inside an unquoted field are text, and no line is swallowed', async () => {
    const r = await load(
      `${H}\n2026-10-01;TV 55" EXEMPLO;-10.00\n2026-10-02;BB;-20.00\n2026-10-03;MONITOR 27" EXEMPLO;-30.00\n2026-10-04;DD;-40.00\n`,
    );
    expect(good(r)).toEqual([
      [2, '2026-10-01', '-10'],
      [3, '2026-10-02', '-20'],
      [4, '2026-10-03', '-30'],
      [5, '2026-10-04', '-40'],
    ]);
    expect(r.rows[0]!.description).toBe('TV 55" EXEMPLO');
    expectClosed(r, 5);
  });

  it('IMP-003: an unterminated quoted field refuses its own line only', async () => {
    const r = await load(`${H}\n2026-10-01;A;-1.00\n2026-10-02;"sem fecho;-500.00\n2026-10-03;C;-3.00\n`);
    expect(good(r)).toEqual([
      [2, '2026-10-01', '-1'],
      [4, '2026-10-03', '-3'],
    ]);
    expect(r.errorsOf(3).join()).toMatch(/aspas/i);
    expect(confirmable(r).map((x) => x.line)).toEqual([2, 4]);
    expectClosed(r, 4);
  });

  it('IMP-003: a quoted field that swallows something shaped like a movement is refused whole', async () => {
    const r = await load(`${H}\n2026-10-01;"abre;-1.00\n2026-10-02;B;-2.00\n2026-10-03;fecha";-3.00\n2026-10-04;D;-4.00\n`);
    expect(good(r)).toEqual([[5, '2026-10-04', '-4']]);
    expect(r.result.skippedLines.filter((s) => s.outcome === 'REFUSED').map((s) => s.lineNumber)).toEqual([3, 4]);
    expectClosed(r, 5);
  });

  it('accepts a legitimate quoted field with a line break and accounts for both lines', async () => {
    const r = await load(`${H}\n2026-10-01;"Linha um\nlinha dois";-1.00\n2026-10-02;B;-2.00`);
    expect(good(r)).toEqual([
      [2, '2026-10-01', '-1'],
      [4, '2026-10-02', '-2'],
    ]);
    expect(r.result.skippedLines.map((s) => [s.lineNumber, s.outcome])).toEqual([
      [1, 'HEADER'],
      [3, 'CONTINUATION'],
    ]);
    expectClosed(r, 4);
  });

  it('TRC-003: a lone CR ends a line, so amounts are never glued to the next date', async () => {
    const mixed = await load(`${H}\r\n2026-10-02;A;-1.10\n2026-10-03;B;-2.10\r2026-10-04;C;-3.10\n2026-10-05;D;-4.10\n`);
    expect(good(mixed).map((x) => x[2])).toEqual(['-1.1', '-2.1', '-3.1', '-4.1']);
    expectClosed(mixed, 5);
    const onlyCr = await load(`${H}\r2026-10-02;A;-10\r2026-10-03;B;-20\r`);
    expect(good(onlyCr).map((x) => x[2])).toEqual(['-10', '-20']);
  });

  it('TRC-010: line numbers are the physical lines of the file, with blanks and preamble listed', async () => {
    const r = await load(`\n${H}\n\n2026-10-01;A;-1.00\n2026-10-02;B;-2.00\n\n2026-10-03;C;-3.00\n`);
    expect(r.rows.map((x) => x.line)).toEqual([4, 5, 7]);
    expect(r.result.skippedLines.map((s) => [s.lineNumber, s.outcome])).toEqual([
      [1, 'IGNORED'],
      [2, 'HEADER'],
      [3, 'IGNORED'],
      [6, 'IGNORED'],
    ]);
    expectClosed(r, 7);
  });

  it('TRC-018: the delimiter is the one that yields the mapped columns, however many commas follow', async () => {
    const r = await load(`${H}\n2026-10-01;a, b, c, d, e, f, g;-1.00\n2026-10-02;h, i, j, k;-2.00`);
    expect(good(r).map((x) => x[2])).toEqual(['-1', '-2']);
  });

  it('IMP-006: an extra separator or a short line is refused, never shifted', async () => {
    const r = await load(`${H}\n2026-10-01;COMPRA; 123;-45.00\n2026-10-02;sem valor\n2026-10-03;C;-3.00;;`);
    expect(good(r)).toEqual([[4, '2026-10-03', '-3']]);
    expect(r.errorsOf(2).join()).toMatch(/colunas/);
    expect(confirmable(r).map((x) => x.line)).toEqual([4]);
  });

  it('IMP-006: a repeated mapped column is refused', async () => {
    expect(await refusalOf(load('date;description;amount;amount\n2026-10-01;X;-1.00;999.00'))).toMatch(/mais do que uma vez/);
  });

  it('TRC-020: a mapped column that does not exist is refused, whatever its role', async () => {
    for (const role of ['currency', 'externalId', 'reference', 'debit', 'credit'] as const) {
      expect(await refusalOf(load(`${H}\n2026-10-01;X;-1.00`, { [role]: 'nada' }))).toMatch(/não existe no ficheiro/);
    }
  });

  it('IMP-016/BL-REM003-06: NUL and lone surrogates are a 400 with the line, storing nothing', async () => {
    for (const bad of ['A\u0000B', 'A\ud800B']) {
      await expect(load(`${H}\n2026-10-01;${bad};-1.00`)).rejects.toMatchObject({ status: 400 });
      expect(await refusalOf(load(`${H}\n2026-10-01;${bad};-1.00`))).toMatch(/linha 2/);
    }
    await expect(load(`${H}\n2026-10-01;A;-1.00`, { currency: 'a\u0000' })).rejects.toMatchObject({ status: 400 });
  });

  it('IMP-016: a huge amount or bank identifier refuses the line, not the request', async () => {
    const r = await load(
      `${H};id\n2026-10-01;A;-999999999999999999999.00;1\n2026-10-02;B;-1.00;${'x'.repeat(5000)}\n2026-10-03;C;-1.00;3`,
      { externalId: 'id' },
    );
    expect(good(r).map((x) => x[0])).toEqual([4]);
    expect(confirmable(r).map((x) => x.line)).toEqual([4]);
  });

  it('bounds hostile input: endless signs in a cell and endless blank lines', async () => {
    const started = Date.now();
    const signs = await load(`${H}\n2026-10-01;A;${'-'.repeat(200_000)}1`);
    expect(good(signs)).toEqual([]);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await refusalOf(load(`${H}\n2026-10-01;A;-1.00\n${'\n'.repeat(30_000)}`))).toMatch(/20000 linhas/);
  }, 120_000);

  it('IMP-017: the stored row keeps the original line, every column and the original headers', async () => {
    const r = await load(`${H};x;x\n2026-10-01; A ;-1.00;um;dois`);
    expect(r.stored[0]!.rawData).toMatchObject({ x: 'um', 'x (2)': 'dois', __line: '2026-10-01; A ;-1.00;um;dois' });
    const bbLine = '01/10/2026,Compra,LOJA,123,"1,00",Saída,coluna extra';
    const bb = await load(`${BBH},Extra\n${bbLine}`, {}, 'BRL');
    expect(bb.stored[0]!.rawData).toMatchObject({ 'Tipo Lançamento': 'Saída', Extra: 'coluna extra', Valor: '1,00', __line: bbLine });
  });
});

describe('values and dates (IMP-005, IMP-006, TRC-016, IMP-019, IMP-015)', () => {
  const one = (value: string, sep: ',' | '.' = ',', mapping: Partial<ColumnMapping> = {}) =>
    load(`${H}\n2026-10-01;X;"${value}"`, { decimalSeparator: sep, ...mapping });

  it.each([
    ['-12.50', ','],
    ['-20.40', ','],
    ['-3,20', '.'],
    ['-1,234560', '.'],
    ['1.5e3', '.'],
    ['1e3', '.'],
    ['12abc50', '.'],
    ['12,50 D', ','],
    ['12,50 (2x)', ','],
    ['REF 123', ','],
    ['02/10/2026', ','],
    ['–12,50', ','],
    ['1.23,45', ','],
    ['0.500', ','],
    // More decimals than the currency: a thousands separator read as a decimal one (senior review, 01 IMP-R05).
    ['1.234', '.'],
    ['--5', '.'],
    ['(-5)', '.'],
    ['-5-', '.'],
    ['5 USD', '.'],
    ['R$ 5,00', ','],
    ['1 234.567,00', ','],
  ] as const)('refuses "%s" with decimal "%s"', async (value, sep) => {
    const r = await one(value, sep);
    expect(good(r)).toEqual([]);
    expect(r.rows[0]!.amount).toBeNull();
  });

  it.each([
    ['-12,50', ',', '-12.5'],
    ['−12,50', ',', '-12.5'],
    ['-1.234,56', ',', '-1234.56'],
    ['€ 1.234,56', ',', '1234.56'],
    ['-1,234.56', '.', '-1234.56'],
    ['(45.20)', '.', '-45.2'],
    ['45.20-', '.', '-45.2'],
    ['+7.00', '.', '7'],
    ['EUR -1.234,50', ',', '-1234.5'],
    ['1 234,56', ',', '1234.56'],
    ['5', '.', '5'],
  ] as const)('reads "%s" with decimal "%s"', async (value, sep, amount) => {
    expect(good(await one(value, sep))).toEqual([[2, '2026-10-01', amount]]);
  });

  it('TRC-016: debit and credit both filled, a negative credit or an unreadable cell are refused', async () => {
    const r = await load(
      'date;description;debit;credit\n2026-10-01;a;100.00;5.00\n2026-10-02;b;;-5.00\n2026-10-03;c;abc;5.00\n2026-10-04;d;0.00;5.00\n2026-10-05;e;-4.00;\n2026-10-06;f;-;3.00',
      {
        amount: undefined,
        debit: 'debit',
        credit: 'credit',
      },
    );
    expect(good(r).map((x) => [x[0], x[2]])).toEqual([
      [5, '5'],
      [6, '-4'],
      [7, '3'],
    ]);
    expect(confirmable(r).map((x) => x.line)).toEqual([5, 6, 7]);
  });

  it.each([
    ['01/01/202', 'DMY'],
    ['01/10/20261', 'DMY'],
    ['01-10-2026 lixo', 'DMY'],
    ['01/10/0026', 'DMY'],
    ['01/10-2026', 'DMY'],
    ['0000-10-01', 'ISO'],
    ['2026-10-011', 'ISO'],
    ['2026-10/01', 'ISO'],
    ['03/04/2026', 'ISO'],
  ] as const)('IMP-019: refuses the date "%s" (%s)', async (value, dateFormat) => {
    const r = await load(`${H}\n${value};A;-1.00`, { dateFormat });
    expect(r.rows[0]!.date).toBeNull();
    expect(good(r)).toEqual([]);
  });

  it.each([
    ['01/10/2026', 'DMY'],
    ['1.10.26', 'DMY'],
    ['10/01/2026', 'MDY'],
    ['2026-10-01', 'DMY'],
    ['2026/10/01', 'ISO'],
    ['2026-10-01 13:45', 'ISO'],
    ['2026-10-01T13:45:10.000Z', 'ISO'],
    ['01/10/2026 08:00:00', 'DMY'],
  ] as const)('still reads the date "%s" (%s)', async (value, dateFormat) => {
    expect(good(await load(`${H}\n${value};A;-1.00`, { dateFormat }))).toEqual([[2, '2026-10-01', '-1']]);
  });

  it('IMP-015/TRC-020: a line in another currency is refused', async () => {
    const r = await load(`${H};cur\n2026-10-01;a;-1.00;BRL\n2026-10-02;b;-2.00;eur\n2026-10-03;c;-3.00;€\n2026-10-04;d;-4.00;euros e tal`, {
      currency: 'cur',
    });
    expect(good(r).map((x) => x[0])).toEqual([3, 4]);
    // A real code is stored as stated, so the confirmation refuses it too; an unknown one has no amount.
    expect(r.stored.map((s) => [s.parsedCurrency, s.parsedAmount === null])).toEqual([
      ['BRL', false],
      ['EUR', false],
      ['EUR', false],
      [null, true],
    ]);
    expect(r.errorsOf(2).join()).toMatch(/BRL.*EUR/);
  });

  it('IMP-015: a Millennium statement in another currency is refused whole', async () => {
    const file = `Moeda:;EUR\n\n${MB}\n02-10-2026;02-10-2026;COMPRA EXEMPLO;-3.29;Débito;996.71`;
    expect(await refusalAsync(() => load(file, MB_MAP, 'BRL'))).toMatch(/EUR.*BRL/);
    const same = await load(file, MB_MAP, 'EUR');
    expect(good(same)).toEqual([[4, '2026-10-02', '-3.29']]);
    expect(same.result.skippedLines.map((s) => s.lineNumber)).toEqual([1, 2, 3]);
    expectClosed(same, 4);
  });
});

describe('bank layouts (IMP-004, TRC-011, IMP-007, XIMP-003, IMP-005)', () => {
  const brl = (lines: string[]) => load(lines.join('\n'), {}, 'BRL');
  const refused = (r: Awaited<ReturnType<typeof load>>) =>
    [
      ...r.result.records.filter((x) => x.errors.length > 0).map((x) => x.lineNumber),
      ...r.result.skippedLines.filter((s) => s.outcome === 'REFUSED').map((s) => s.lineNumber),
    ].sort((a, b) => a - b);

  it('IMP-004: Banco do Brasil reports every line it does not import', async () => {
    const r = await brl([
      BBH,
      '01/10/2026,Compra,OK,1,"-1,00",Saída',
      '02/10/26,Compra,TWO DIGIT YEAR,2,"-2,00",Saída',
      '31/09/2026,Compra,BAD DATE,3,"-3,00",Saída',
      '02/10/2026,Saldo Devedor - juros cobrados,EXEMPLO,4,"-7,00",Saída',
      ',,continuação do histórico,,,',
      '02/10/2026,Compra,SEM VALOR,5,,Saída',
      '03/10/2026,Compra,SEPARADOR TROCADO,6,"-300.00",Saída',
      '03/10/2026,S A L D O,,0,"-1,00",',
    ]);
    expect(good(r).map((x) => x[0])).toEqual([2]);
    expect(confirmable(r).map((x) => x.line)).toEqual([2]);
    expect(refused(r)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(r.result.warnings.length).toBeGreaterThan(0);
    expectClosed(r, 9);
  });

  it('IMP-004/TRC-011: Bradesco reports bad rows, continuations and movements after Total', async () => {
    const r = await brl([
      'Extrato de: Ag: 0000 | Conta: 0000000-0',
      BRH,
      '01/10/2026;OK;1;;1,00;',
      '02/10/26;TWO DIGIT YEAR;2;;2,00;',
      ';DETALHE EM SEGUNDA LINHA;;;;',
      '02/10/2026;DOIS VALORES;3;5,00;2,00;',
      '02/10/2026;SEM VALOR;4;;;',
      '02/10/2026;PONTO DECIMAL;5;;-300.00;',
      'Total;;;;1,00;',
      'Últimos Lançamentos;;;;;',
      BRH,
      '02/10/2026;AFTER TOTAL;6;;2,00;',
      'Os dados acima têm como base o processamento',
    ]);
    expect(good(r).map((x) => x[0])).toEqual([3]);
    expect(confirmable(r).map((x) => x.line)).toEqual([3]);
    expect(refused(r)).toEqual([4, 5, 6, 7, 8, 12]);
    expectClosed(r, 13);
  });

  it('IMP-007/XIMP-003: the D suffix means debit in the movement and in the balance check alike', async () => {
    const r = await brl([
      BBH,
      '30/09/2026,Saldo Anterior,,0,"1.000,00",',
      '01/10/2026,Compra,LOJA EXEMPLO,1,"60,00 D",',
      '01/10/2026,Compra,LOJA EXEMPLO,2,"-40,00 D",Saída',
      '01/10/2026,S A L D O,,0,"900,00 C",',
    ]);
    expect(good(r).map((x) => x[2])).toEqual(['-60', '-40']);
    expect(r.result.warnings).toEqual([]);
  });

  it('IMP-007: contradictory sign, suffix and type are refused', async () => {
    const r = await brl([
      BBH,
      '01/10/2026,Compra,A,1,"-60,00 C",',
      '01/10/2026,Compra,B,2,"60,00 C",Saída',
      '01/10/2026,Compra,C,3,"-60,00",Entrada',
      '01/10/2026,Compra,D,4,"60,00",Outro',
      '01/10/2026,Compra,E,5,"+60,00",Saída',
      '01/10/2026,Compra,F,6,"60,00",',
    ]);
    expect(good(r).map((x) => [x[0], x[2]])).toEqual([[7, '60']]);
    expect(confirmable(r).map((x) => x.line)).toEqual([7]);
  });
});
