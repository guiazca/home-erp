/**
 * Extrato em PDF pelo pipeline real de importação, contra PostgreSQL. O PDF é gerado aqui, com
 * texto sintético numa camada de texto, para não versionar binários.
 *
 * Regras: uma linha de movimento tem data ISO, descrição e montante com duas casas. Qualquer outra
 * linha recusa o ficheiro inteiro (nada se perde em silêncio). Um PDF sem texto (digitalizado) é
 * recusado, nunca lido por OCR. Antes deste ficheiro, o caminho PDF só tinha testes unitários.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { refusalOf } from './refusal-text';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

let H: Awaited<ReturnType<typeof makeHousehold>>;

beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'PDF');
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** PDF mínimo de uma página, com uma linha de texto por entrada. Tabela xref calculada. */
function buildPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const ops = lines.map((l, i) => `${i === 0 ? '' : '0 -16 Td '}(${esc(l)}) Tj`).join('\n');
  const stream = lines.length ? `BT /F1 12 Tf 40 760 Td\n${ops}\nET` : '';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

const upload = (accountId: string, pdf: Buffer) =>
  imports.createBatch(H.householdId, {
    accountId,
    filename: 'extrato-sintetico.pdf',
    contentBase64: pdf.toString('base64'),
    mapping: { date: 'date', description: 'description', amount: 'amount' },
  });

const account = () =>
  accounts.create(H.householdId, {
    name: `Conta PDF ${Math.random().toString(36).slice(2, 6)}`,
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
  });

describe('extrato em PDF com camada de texto', () => {
  it('as linhas de movimento viram registos com data, descrição e montante exatos', async () => {
    const conta = await account();
    const batch = await upload(conta.id, buildPdf(['2026-11-14 Supermercado Teste -100.00', '2026-11-15 Salario Teste 500.00']));

    expect(batch.records).toHaveLength(2);
    expect(batch.records[0]).toMatchObject({ date: '2026-11-14', description: 'Supermercado Teste', amount: '-100.000000', errors: [] });
    expect(batch.records[1]).toMatchObject({ date: '2026-11-15', description: 'Salario Teste', amount: '500.000000', errors: [] });
  });

  it('grava o tipo e o formato do ficheiro recebido, não os de um CSV (auditoria financeira, FIN-016)', async () => {
    const conta = await account();
    const batch = await upload(conta.id, buildPdf(['2026-11-14 Supermercado Teste -1.00']));
    const stored = await prisma.importBatch.findUniqueOrThrow({
      where: { id: batch.batchId },
      select: { format: true, file: { select: { mimeDeclared: true } } },
    });
    expect(stored).toEqual({ format: 'pdf', file: { mimeDeclared: 'application/pdf' } });
  });

  it('uma linha que não é movimento (um saldo, por exemplo) recusa o ficheiro inteiro, com o número da linha', async () => {
    const conta = await account();
    const message = await refusalOf(upload(conta.id, buildPdf(['2026-11-14 Supermercado Teste -100.00', 'Saldo final 1400,00'])));
    expect(message).toMatch(/linha 2/);
    expect(await prisma.importBatch.count({ where: { householdId: H.householdId, accountId: conta.id } })).toBe(0);
  });

  it('um PDF sem camada de texto (digitalizado, vazio) é recusado; não há OCR nem adivinhação', async () => {
    const conta = await account();
    await refusalOf(upload(conta.id, buildPdf([])));
    expect(await prisma.importBatch.count({ where: { householdId: H.householdId, accountId: conta.id } })).toBe(0);
  });

  it('um ficheiro com extensão .pdf que não é PDF é recusado antes de ser lido', async () => {
    const conta = await account();
    await refusalOf(
      imports.createBatch(H.householdId, {
        accountId: conta.id,
        filename: 'falso.pdf',
        content: '2026-11-14;Supermercado;-100.00',
        mapping: { date: 'date', description: 'description', amount: 'amount' },
      }),
    );
    expect(await prisma.importBatch.count({ where: { householdId: H.householdId, accountId: conta.id } })).toBe(0);
  });
});
