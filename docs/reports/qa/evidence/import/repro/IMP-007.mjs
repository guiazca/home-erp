// IMP-007: Banco do Brasil value with a "D" suffix is imported as CREDIT while the statement balance check passes.
import { setup, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp007');
await ctx.rule('EXEMPLO', ctx.income);
const acc = await ctx.account('bb', 'BRL', '1000.00');
const csv = ['Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento', '30/09/2026,Saldo Anterior,,0,"1.000,00",',
  '01/10/2026,Compra,LOJA EXEMPLO,1,"60,00 D",', '01/10/2026,S A L D O,,0,"940,00",'].join('\n');
const p = await ctx.preview(acc, csv, { date: 'x', description: 'y', amount: 'z' });
await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, categoryId: ctx.income }]);
const detail = { bank: p.detectedBank, parsed: p.records[0].amount, warnings: p.warnings, balance: await ctx.balance(acc), statementClosingBalance: '940.000000' };
report('IMP-007', p.records[0].amount === '60.000000' && p.warnings.length === 0, detail);
