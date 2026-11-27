// XIMP-002: with the screen defaults, legitimate new purchases are left unselected (second identical line
// of the same file; same amount within 3 days of another purchase) and the result message reports
// "Ignoradas: 0". First argument is the WEB base URL. Fresh database. Exit 1 = present.
//   node XIMP-002.mjs http://127.0.0.1:5189
import { ui } from '../harness/uilib.mjs';
const u = await ui(process.argv[2] ?? 'http://127.0.0.1:5189');
const csv = (rows) => ['Data;Descrição;Valor', ...rows].join('\n') + '\n';
let present = false;
try {
  const w = await u.fresh('x2');
  await u.api('POST', '/categorization/rules', { pattern: 'PADARIA', categoryId: w.exp });
  const go = async (file) => { await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio'); await u.upload(file); await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.analyse(); };
  const bal = async () => (await u.api('GET', '/accounts')).find((a) => a.id === w.bank).balance;
  await go(csv(['05-10-2026;PADARIA QA;-1,20', '05-10-2026;PADARIA QA;-1,20']));
  console.log('same file:', (await u.rows()).map((r) => `${r.import} ${r.state}`));
  const m1 = await u.confirm(); const b1 = await bal();
  console.log(m1, '| balance', b1, '(truth -2.40)');
  await go(csv(['07-10-2026;PADARIA QA;-1,20', '20-10-2026;PADARIA QA;-1,20']));
  console.log('new purchases:', (await u.rows()).map((r) => `${r.date} ${r.import} ${r.state}`));
  const m2 = await u.confirm(); const b2 = await bal();
  console.log(m2, '| balance', b2, '(truth -4.80)');
  present = b2 !== '-4.800000' && /Ignoradas: 0/.test(m2);
} finally { await u.b.close(); }
console.log(present ? 'DEFECT PRESENT' : 'defect absent');
process.exit(present ? 1 : 0);
