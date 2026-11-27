// IMP-005 through the real screen, plus mapping carried over from a previous file.
import { ui } from './uilib.mjs';
import { csv, ledger, balance, log } from './lib.mjs';
const u = await ui();
{
  const w = await u.fresh('i005');
  await u.api('POST', '/categorization/rules', { pattern: 'LOJA', categoryId: w.exp });
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(csv(['2026-10-02;LOJA QA UM;-12.50', '2026-10-03;LOJA QA DOIS;-7.90'], 'Date;Description;Amount'));
  log('A) dot file, mapping defaults', await u.mappingState());
  await u.singleAmount(); await u.setSelect('#map-amount', 'Amount'); await u.setSelect('#map-dateformat', 'Ano-Mês-Dia');
  await u.analyse();
  log('rows', await u.rows()); await u.b.shot('imp005-default-comma-preview.png');
  log('result', await u.confirm()); log('DB', balance(w.bank), ledger(w.bank));
}
{
  const w = await u.fresh('i005b');
  await u.api('POST', '/categorization/rules', { pattern: 'LOJA', categoryId: w.exp });
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  const mill = ['Extrato de movimentos;', 'Moeda:;EUR', '', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;LOJA MILL QA;-3.29;Débito;996.71'].join('\n');
  await u.upload(mill, 'millennium.csv');
  log('B1) Millennium mapping (auto)', await u.mappingState());
  await u.analyse(); log('result', await u.confirm());
  // second file of the same session: another bank, decimal comma. The user only picks the file.
  await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(csv(['05-10-2026;LOJA OUTRO BANCO;-12,50', '06-10-2026;LOJA OUTRO BANCO DOIS;-7,90'], 'Data;Descrição;Valor'), 'outro.csv');
  log('B2) generic comma file right after Millennium', await u.mappingState());
  await u.b.shot('ximp-carryover-mapping.png');
  // the amount column name differs, so the user must pick it; everything else is left as shown
  await u.setSelect('#map-amount', 'Valor'); await u.analyse();
  log('rows', await u.rows(), await u.footer()); await u.b.shot('ximp-carryover-preview.png');
  log('result', await u.confirm()); log('DB', balance(w.bank), ledger(w.bank));
}
await u.b.close();
