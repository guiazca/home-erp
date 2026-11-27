// UI-021: misleading states. (a) a search without matches says "register the first one"; (b) while statements are
// still loading, the card payment form says nothing is owed.
import { run, setup, browser, open, press, setField, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  const card = await must('POST', '/cards', { name: 'Cartão Repro', currency: 'EUR', closingDay: 25, dueDay: 8 });
  await must('POST', '/transactions/expense', { cardId: card.id, categoryId: expense[0].id, amount: '90.00', currency: 'EUR', date: '2026-11-10', description: 'Compra cartão' }); void account;
  const b = await browser(); await open(b, '/transacoes'); await setField(b, 'Pesquisar', 'zzz-nada'); await b.sleep(1500);
  const search = await b.evaluate(`document.querySelector('main').innerText.includes('Registe a primeira')`);
  await open(b, '/cartoes');
  b.on('Fetch.requestPaused', (p) => setTimeout(() => void b.send('Fetch.continueRequest', { requestId: p.requestId }), 4000));
  await b.send('Fetch.enable', { patterns: [{ urlPattern: '*/statements' }] });
  await b.mouseClick(`[...document.querySelectorAll('main button')].find((x) => x.textContent === 'Pagar cartão')`); await b.sleep(700);
  const whileLoading = await b.run(`return [...field('Fatura').options].map((o) => o.text)`);
  await b.sleep(5000); const loaded = await b.run(`return [...field('Fatura').options].map((o) => o.text)`);
  await finish(b, search || whileLoading.join().includes('Nada em dívida'), { emptySearchSaysRegisterFirst: search, whileLoading, loaded });
});
