// U5: the transactions screen lists only the 100 latest dates; an expense entered today is not visible
// when there are future installments. Fresh empty database. arg: API base URL.
import { main, evidence, today, addDays } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const d = today();
  await s.account('Conta Ordem');
  const card = await s.post('/cards', { name: 'Cartao Base', currency: 'EUR', closingDay: 25, dueDay: 8 });
  // Two ordinary purchases in 60 instalments each: 120 future-dated rows.
  for (const name of ['Sofa', 'Frigorifico']) {
    await s.post('/transactions/installment-purchase', { cardId: card.id, categoryId: s.leaf('EXPENSE').id, totalAmount: '600.00', installmentCount: 60, currency: 'EUR', purchaseDate: d, description: name });
  }
  await s.post('/transactions/expense', { accountId: (await s.get('/accounts')).find((a) => a.name === 'Conta Ordem').id, categoryId: s.leaf('EXPENSE').id, amount: '7.00', currency: 'EUR', date: addDays(d, -1), description: 'Despesa de ontem' });
  await ui.login();
  const rows = () => ui.run(`return all('main table tbody tr').map((r) => norm(r.cells[0].textContent) + ' | ' + norm(r.cells[1].textContent))`);
  await ui.nav('Transações', 1500);
  await ui.click('Despesa', { scope: '.page-header' });
  await ui.type('Valor', '23,45'); await ui.type('Descrição', 'Padaria hoje'); await ui.choose('Categoria', ' / ', 'main form'); await ui.choose('Pago com', 'Conta Ordem');
  await ui.click('Guardar', { scope: 'main form', wait: 2000 });
  const after = await rows();
  const out = {
    rowsShown: after.length, first: after[0], last: after.at(-1),
    todayVisible: after.some((r) => r.includes('Padaria hoje')),
    formClosed: !(await ui.buttonState('Guardar', 'main')),
    messages: await ui.messages(),
    pagingControls: await ui.run(`return all('main button, main a').map(nameOf).filter((n) => /mais|seguinte|anterior|próxim|página/i.test(n))`),
    dateFilterOnScreen: await ui.run(`return all('main input[type=date], main input[type=month]').length`),
    totalCountOnScreen: (await ui.text()).match(/\b\d+ (de \d+|resultados|movimentos)\b/)?.[0] ?? null,
    api: await (async () => { const r = await s.get('/transactions?limit=100'); return { items: r.items.length, nextCursor: r.nextCursor !== null }; })(),
    totalInApi: await (async () => { let n = 0, cursor = ''; do { const r = await s.get(`/transactions?limit=200${cursor ? `&cursor=${cursor}` : ''}`); n += r.items.length; cursor = r.nextCursor; } while (cursor); return n; })(),
  };
  await ui.shot('u5-lista.png');
  // Workarounds a person has: search and type filter.
  await ui.type('Pesquisar', 'Padaria'); await ui.sleep(1200);
  out.search = await rows();
  out.cancelFromSearch = !!(await ui.buttonState('Anular Padaria hoje'));
  await ui.type('Pesquisar', ''); await ui.sleep(900);
  await ui.choose('Tipo', 'Despesa'); await ui.sleep(1200);
  out.typeFilterShowsToday = (await rows()).some((r) => r.includes('Padaria hoje'));
  await ui.choose('Tipo', 'Todos');
  // CSV export (default period: this month up to today) contains the hidden rows.
  await ui.click('Exportar CSV', { wait: 600 });
  const href = await ui.run(`return all('main a').find((a) => nameOf(a).startsWith('Descarregar'))?.getAttribute('href')`);
  const csv = await ui.br.evaluate(`fetch(${JSON.stringify(href)}).then((r) => r.text())`);
  out.csv = { href, hasToday: csv.includes('Padaria hoje'), lines: csv.trim().split('\n').length };
  // Same cap elsewhere: the calendar's "which movement paid it" list (limit=200).
  out.apiTop200HasToday = (await s.get('/transactions?limit=200')).items.some((t) => t.description === 'Padaria hoje');
  evidence('U5.json', out);
  console.log(JSON.stringify(out, null, 1));
  return out.rowsShown === 100 && !out.todayVisible && out.pagingControls.length === 0;
}, { shots: '.' });
