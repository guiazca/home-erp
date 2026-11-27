// UTF-16 file through the real screen; recurring same-amount purchases with default choices;
// carry-over of the Millennium decimal separator after a client-side navigation.
import { ui } from './uilib.mjs';
import { csv, ledger, balance, log } from './lib.mjs';
const u = await ui();
{
  const w = await u.fresh('utf16');
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  const text = 'Data;Descrição;Valor\r\n02-10-2026;CAFÉ QA;-2,50\r\n';
  await u.upload('', 'utf16.csv', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]));
  await u.b.sleep(500);
  log('UTF-16: mapping step options', await u.b.evaluate(`[...(document.querySelector('#map-date')?.options ?? [])].map(o=>JSON.stringify(o.value))`));
  const has = await u.b.evaluate(`Boolean(document.querySelector('#map-date'))`);
  if (has) {
    await u.singleAmount();
    for (const [id, idx] of [['#map-date', 1], ['#map-desc', 2], ['#map-amount', 3]]) { await u.b.evaluate(`(() => { const s = document.querySelector('${id}'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s, s.options[${idx}].value); s.dispatchEvent(new Event('change',{bubbles:true})); })()`); await u.b.sleep(200); }
    await u.clickText('Analisar ficheiro'); await u.b.sleep(1500);
    log('UTF-16 analyse ->', await u.b.evaluate(`[...document.querySelectorAll('.alert--error')].map(e=>e.innerText.slice(0,200).replace(/\\n/g,' ')).join(' | ') || 'no error'`));
    await u.b.shot('ximp-utf16.png');
  } else log('UTF-16:', await u.b.evaluate(`[...document.querySelectorAll('.alert--error')].map(e=>e.innerText).join(' | ')`));
}
{
  const w = await u.fresh('recurring');
  await u.api('POST', '/categorization/rules', { pattern: 'PADARIA', categoryId: w.exp });
  const go = async (file) => { await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio'); await u.upload(file); await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.analyse(); };
  await go(csv(['05-10-2026;PADARIA QA;-1,20'], 'Data;Descrição;Valor')); await u.confirm();
  await go(csv(['05-10-2026;PADARIA QA;-1,20', '06-10-2026;PADARIA QA;-1,20', '08-10-2026;PADARIA QA;-1,20', '20-10-2026;PADARIA QA;-1,20'], 'Data;Descrição;Valor'));
  log('recurring rows', (await u.rows()).map((r) => `${r.date} ${r.import} ${r.state}`), await u.footer()); await u.b.shot('ximp-recurring-default.png');
  log('result', await u.confirm()); log('DB', balance(w.bank), '(truth -4.80 / 4)');
}
{
  const w = await u.fresh('nav');
  await u.api('POST', '/categorization/rules', { pattern: 'LOJA', categoryId: w.exp });
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(['Moeda:;EUR', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;LOJA MILL;-3.29;Débito;996.71'].join('\n'), 'm.csv');
  await u.analyse(); await u.confirm();
  await u.nav('Contas'); await u.nav('Importar'); await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(csv(['05-10-2026;LOJA OUTRO;-12,50'], 'Data;Descrição;Valor'));
  log('after navigating away and back, mapping', await u.mappingState());
}
await u.b.close();
