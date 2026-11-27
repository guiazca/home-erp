// XIMP-001: the column mapping chosen (or auto-set) for one statement silently carries over to the next
// one on the same screen (decimal separator, date format). UI defect: the first argument is the WEB base
// URL (it proxies /api to the API). Fresh empty database assumed. Exit 1 = defect present, 0 = absent.
//   node XIMP-001.mjs http://127.0.0.1:5189
import { ui } from '../harness/uilib.mjs';
const WEB = process.argv[2] ?? 'http://127.0.0.1:5189';
const u = await ui(WEB);
const csv = (rows, header) => [header, ...rows].join('\n') + '\n';
const rule = (w) => u.api('POST', '/categorization/rules', { pattern: 'LOJA', categoryId: w.exp });
const balanceOf = async (id) => (await u.api('GET', '/accounts')).find((a) => a.id === id).balance;
let present = false;
try {
  // Part A: Millennium (dot decimal, set automatically) followed by a comma-decimal file.
  const w = await u.fresh('x1a'); await rule(w);
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(['Moeda:;EUR', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;LOJA MILL;-3.29;Débito;996.71'].join('\n'), 'millennium.csv');
  await u.analyse(); await u.confirm();
  await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(csv(['05-10-2026;LOJA OUTRO;-12,50'], 'Data;Descrição;Valor'), 'other.csv');
  const state = await u.mappingState();
  await u.setSelect('#map-amount', 'Valor'); await u.analyse();
  const rows = await u.rows(); await u.confirm();
  const bal = await balanceOf(w.bank);
  console.log('A: decimal separator shown =', state.decimal, '| preview', rows.map((r) => `${r.import} ${r.amount}`), '| balance', bal, '(truth -15.79)');
  if (bal === '-1253.290000') present = true;
  // Part B: month/day chosen for one file stays for the next; the same statement is then NEW and pre-selected.
  const v = await u.fresh('x1b'); await rule(v);
  const pt = csv(['03-04-2026;LOJA PT;-20,00'], 'Data;Descrição;Valor');
  const go = async (file) => { await u.setSelect('#imp-account', 'Banco Ficticio'); await u.upload(file); await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.analyse(); };
  await u.openImport(); await go(pt); await u.confirm();
  await u.setSelect('#imp-account', 'Banco Ficticio'); await u.upload(csv(['10-15-2026;LOJA US;-1,00'], 'Data;Descrição;Valor'));
  await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.setSelect('#map-dateformat', 'Mês/Dia/Ano'); await u.analyse(); await u.confirm();
  await go(pt);
  const again = await u.rows();
  console.log('B: same statement reloaded:', again.map((r) => `${r.import} ${r.date} ${r.state}`));
  await u.confirm();
  const bb = await balanceOf(v.bank);
  console.log('B: balance', bb, '(truth -21.00)');
  if (bb === '-41.000000') present = true;
} finally { await u.b.close(); }
console.log(present ? 'DEFECT PRESENT' : 'defect absent');
process.exit(present ? 1 : 0);
