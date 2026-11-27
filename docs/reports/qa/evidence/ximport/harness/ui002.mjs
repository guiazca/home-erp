// IMP-002 through the real screen.
import { ui } from './uilib.mjs';
import { csv, ledger, balance, log } from './lib.mjs';
const u = await ui();
const H = 'Data;Descrição;Valor;Id';
const w = await u.fresh('i002');
await u.api('POST', '/categorization/rules', { pattern: 'LOJA', categoryId: w.exp });
const go = async (file, setExt = true) => {
  await u.upload(file);
  log('  mapping before touching', await u.mappingState());
  await u.singleAmount(); await u.setSelect('#map-amount', 'Valor');
  if (setExt) await u.setSelect('#map-extid', 'Id');
  await u.analyse();
};
await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
const A = csv(['02-10-2026;LOJA PADARIA;-3,00;X1', '03-10-2026;LOJA FARMACIA;-12,00;X1', '04-10-2026;LOJA GASOLINA;-40,00;X1'], H);
await go(A);
log('rows', await u.rows(), await u.footer()); await u.b.shot('imp002-preview.png');
log('result:', await u.confirm()); await u.b.shot('imp002-result.png');
log('DB', balance(w.bank), ledger(w.bank));
// Same SPA session, next file: does the mapping persist? A different movement reusing X1.
const B = csv(['20-11-2026;LOJA TOTALMENTE DIFERENTE;-999,99;X1'], H);
await go(B, false);
log('rows B', await u.rows(), await u.footer()); await u.b.shot('imp002-reused-id-preview.png');
// Retry the first file: the two dropped lines
await u.clickText('Recomeçar');
await go(A, false);
log('retry A rows', await u.rows(), await u.footer()); await u.b.shot('imp002-retry-preview.png');
await u.tick(3); await u.tick(4);
log('retry result:', await u.confirm()); log('DB', balance(w.bank), ledger(w.bank));
await u.b.close();
