// UI-022: leaving a filled form (sidebar link or reload) discards it without any warning.
import { run, setup, browser, open, press, setField, finish } from './_common.mjs';
run(async () => {
  await setup();
  const b = await browser(); const dialogs = []; b.on('Page.javascriptDialogOpening', (p) => dialogs.push(p.type));
  await open(b, '/transacoes'); await press(b, 'Despesa'); await setField(b, 'Descrição', 'texto por guardar');
  await b.evaluate(`document.querySelector('nav a[href="/contas"]').click()`); await b.sleep(500); await b.evaluate(`document.querySelector('nav a[href="/transacoes"]').click()`); await b.sleep(800);
  const after = await b.evaluate(`document.querySelector('#e-desc')?.value ?? null`);
  const asked = await b.evaluate(`Boolean(document.querySelector('dialog[open]'))`);
  await finish(b, after === null && !asked && dialogs.length === 0, { valueAfterReturn: after, warnings: dialogs.length });
});
