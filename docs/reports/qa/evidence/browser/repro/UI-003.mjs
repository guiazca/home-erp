// UI-003: when the connection drops, forms show no message; after a lost response the retry duplicates the expense.
import { run, setup, browser, open, press, setField, pickFirst, button, finish } from './_common.mjs';
run(async () => {
  const { must } = await setup();
  const b = await browser();
  let mode = null;
  b.on('Fetch.requestPaused', (p) => { if (mode && p.request.method === 'POST') void b.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'ConnectionReset' }); else void b.send('Fetch.continueRequest', { requestId: p.requestId }); });
  await open(b, '/transacoes'); await press(b, 'Despesa');
  await setField(b, 'Valor', '42,00'); await setField(b, 'Descrição', 'Resposta perdida'); await pickFirst(b, 'Categoria'); await pickFirst(b, 'Pago com');
  await b.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/transactions/expense', requestStage: 'Response' }] });
  const count = async () => (await must('GET', '/transactions?search=Resposta%20perdida')).items.length;
  mode = 'lost'; await b.mouseClick(button('Guardar')); await b.sleep(1500);
  const afterFirst = { rows: await count(), alerts: await b.evaluate(`[...document.querySelectorAll('[role=alert],[role=status]')].map((e) => e.textContent)`), formOpen: await b.evaluate(`Boolean(document.querySelector('#e-amount'))`), buttonEnabled: await b.evaluate(`!document.querySelector('#e-amount')?.closest('form').querySelector('[type=submit]').disabled`) };
  mode = null; await b.mouseClick(button('Guardar')); await b.sleep(1500);
  const rows = await count();
  await finish(b, afterFirst.alerts.length === 0 && rows === 2, { afterFirstClick: afterFirst, rowsAfterRetry: rows });
});
