// IMP-001 through the real screen, all the way to confirmation.
import { ui } from './uilib.mjs';
import { csv, ledger, balance, batchRow, sql, log } from './lib.mjs';
const u = await ui();
const HEAD = 'Data;Descrição;Valor';
const A = csv(['02-10-2026;CAFE FICTICIO;-2,50'], HEAD);
const B = csv(['02-10-2026;CAFE FICTICIO;-2,50', '02-10-2026;CAFE FICTICIO;-2,50', '03-10-2026;MERCADO FICTICIO;-10,00'], HEAD);
const flow = async (file, shot) => {
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio'); await u.upload(file);
  log('  mapping defaults', await u.mappingState());
  await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.analyse();
};
for (const variant of ['defaults', 'tick-one', 'tick-both', 'same-file-defaults']) {
  const w = await u.fresh('i001');
  await u.api('POST', '/categorization/rules', { pattern: 'CAFE', categoryId: w.exp });
  await u.api('POST', '/categorization/rules', { pattern: 'MERCADO', categoryId: w.exp });
  log(`=== ${variant}`);
  if (variant !== 'same-file-defaults') {
    await flow(A); log('  A:', await u.confirm());
  }
  await flow(B);
  log('  rows', await u.rows()); log('  footer', await u.footer());
  await u.b.shot(`imp001-${variant}-preview.png`);
  if (variant === 'tick-one') await u.tick(3);
  if (variant === 'tick-both') { await u.tick(2); await u.tick(3); }
  if (variant !== 'defaults') log('  after ticking', (await u.rows()).map((r) => `${r.line} ${r.import} ${r.state} ${r.selects}`), await u.footer());
  log('  result message:', await u.confirm());
  await u.b.shot(`imp001-${variant}-result.png`);
  const coffees = ledger(w.bank).filter((x) => x[3] === 'CAFE FICTICIO').length;
  log(`  DB: coffees=${coffees}, balance/count`, balance(w.bank), ledger(w.bank));
}
log('browser problems', u.b.problems.filter((p) => !/auth\/me/.test(p)));
await u.b.close();
