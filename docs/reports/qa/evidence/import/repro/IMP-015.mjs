// IMP-015: a Millennium statement that declares EUR is accepted into a BRL account (warning only) and booked 1:1.
import { setup, uiDefaultSelections, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp015');
await ctx.rule('EXEMPLO', ctx.expense);
const acc = await ctx.account('brl', 'BRL', '0');
const csv = ['Moeda:;EUR', '', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;COMPRA EXEMPLO;-3.29;Débito;996.71'].join('\n');
const p = await ctx.preview(acc, csv, { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
const res = await ctx.confirm(p.batchId, uiDefaultSelections(p));
const t = (await ctx.movements(acc))[0];
report('IMP-015', res.imported === 1, { warnings: p.warnings, preselectedAndImported: res.imported, booked: t && `${t.amount} ${t.currency}`, statementCurrency: 'EUR' });
