// IMP-004: Banco do Brasil / Bradesco layouts drop movement rows without any report.
import { setup, report } from './_lib.mjs';
const ctx = await setup(process.argv[2], 'imp004');
const acc = await ctx.account('brl', 'BRL', '0');
const M = { date: 'x', description: 'y', amount: 'z' };
const BBH = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
const BH = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)';
const cases = {
  bbTwoDigitYearAndBadDate: [3, [BBH, '01/10/2026,Compra,OK,1,"-1,00",Saída', '02/10/26,Compra,TWO DIGIT YEAR,2,"-2,00",Saída', '31/09/2026,Compra,BAD DATE,3,"-3,00",Saída']],
  bbLabelStartingWithSaldo: [2, [BBH, '01/10/2026,Compra,OK,1,"-1,00",Saída', '02/10/2026,Saldo Devedor - juros cobrados,EXEMPLO,2,"-7,00",Saída']],
  bradescoTwoDigitYear: [2, [BH, '01/10/2026;OK;1;;1,00;', '02/10/26;TWO DIGIT YEAR;2;;2,00;', 'Total;;;;;']],
  bradescoSectionAfterTotal: [3, [BH, '01/10/2026;OK;1;;1,00;', 'Total;;;;1,00;', 'Últimos Lançamentos', BH, '02/10/2026;AFTER TOTAL A;2;;2,00;', '03/10/2026;AFTER TOTAL B;3;;3,00;']],
};
const out = {};
let silent = 0;
for (const [name, [inFile, lines]] of Object.entries(cases)) {
  const p = await ctx.preview(acc, lines.join('\n'), M);
  out[name] = { movementRowsInFile: inFile, rowsInPreview: p.records.length, withErrors: p.summary.withErrors, warnings: p.warnings };
  if (p.records.length < inFile && p.summary.withErrors === 0 && p.warnings.length === 0) silent++;
}
report('IMP-004', silent > 0, out);
