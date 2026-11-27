// IMP-021 (benefit import, Windows-1252) and IMP-022 (UI: reverting an optional column to "Nenhuma").
import { ui } from './uilib.mjs';
import { csv, sql, log } from './lib.mjs';
const u = await ui();
{
  const w = await u.fresh('i021');
  const card = await u.api('POST', '/benefit-cards', { name: 'Vale Ficticio', currency: 'EUR' });
  await u.b.goto('http://127.0.0.1:5189/beneficios'); await u.b.sleep(800);
  await u.b.evaluate(`[...document.querySelectorAll('button,a')].find(x=>x.textContent.trim()==='Vale Ficticio').click()`); await u.b.sleep(800);
  await u.b.waitFor(`[...document.querySelectorAll('button')].some(x=>x.textContent.trim()==='Importar extrato')`);
  await u.b.evaluate(`[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Importar extrato').click()`);
  await u.waitSel('#bi-file');
  const bytes = Buffer.from('Data;Descrição;Valor\n02-10-2026;PADARIA SÃO JOÃO CAFÉ;-4,20\n', 'latin1');
  await u.b.evaluate(`(() => { const i = document.querySelector('#bi-file'); const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify([...bytes])})], 'vale.csv', {type:'text/csv'})); i.files = dt.files; i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await u.b.sleep(900);
  log('IMP-021 form', await u.b.evaluate(`[...document.querySelectorAll('form select')].map(s=>s.options[s.selectedIndex]?.text)`));
  // the description column header is itself corrupted: pick whatever option looks like it
  await u.b.evaluate(`(() => { const sel = [...document.querySelectorAll('form select')]; const d = sel[1]; if (!d.value) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(d, [...d.options].find(o=>o.text.startsWith('Descri')).value); d.dispatchEvent(new Event('change',{bubbles:true})); } })()`);
  await u.b.sleep(300);
  await u.clickText('Pré-visualizar'); await u.b.has('Confirmar importação'); await u.b.shot('imp021-preview.png');
  log('IMP-021 stored description', sql(`select r."parsedDescription" from imported_records r join import_batches b on b.id=r."batchId" where b."accountId"='${card.id}'`));
  log('IMP-021 stored original file sha/size', sql(`select f."sizeBytes", ${bytes.length} as original_bytes from import_batches b join file_objects f on f.id=b."fileId" where b."accountId"='${card.id}'`));
}
{
  const w = await u.fresh('i022');
  await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
  await u.upload(csv(['02-10-2026;LOJA;-1,00;ID1'], 'Data;Descrição;Valor;Id'));
  await u.singleAmount(); await u.setSelect('#map-amount', 'Valor');
  await u.setSelect('#map-extid', 'Id'); await u.setSelect('#map-extid', 'Nenhuma');
  await u.clickText('Analisar ficheiro'); await u.b.sleep(1200);
  log('IMP-022 UI after reverting externalId to Nenhuma:', await u.b.evaluate(`[...document.querySelectorAll('.alert--error')].map(e=>e.innerText).join(' | ') || 'no error'`));
  await u.b.shot('imp022-nenhuma-400.png');
  await u.clickText('Recomeçar'); await u.upload(csv(['02-10-2026;LOJA B;-2,00'], 'Data;Descrição;Valor'));
  log('IMP-022 next file after Recomeçar, mapping state', await u.mappingState());
  await u.clickText('Analisar ficheiro'); await u.b.sleep(1200);
  log('IMP-022 next file:', await u.b.evaluate(`[...document.querySelectorAll('.alert--error')].map(e=>e.innerText).join(' | ') || (document.body.innerText.includes('Rever antes') ? 'preview ok' : 'no error')`));
}
await u.b.close();
