// U4: pairing is one click without confirmation; cancelling the transfer does not restore the originals.
// Then recovery inside the app for (a) manually entered and (b) imported originals. Fresh database. arg: API base URL.
import { main, evidence, today, addDays } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const d = today();
  const date = d;
  const A = await s.account('Conta Ordem', { openingBalance: '1000.00' });
  const B = await s.account('Conta Poupanca', { type: 'SAVINGS', openingBalance: '0.00' });
  const provider = await s.post('/providers', { name: 'Fornecedor U4', serviceType: 'other', country: 'PT' });
  const contract = await s.post('/contracts', { providerId: provider.id, name: 'Contrato U4', currency: 'EUR', startDate: addDays(d, -90), frequency: 'MONTHLY' });
  const mkBill = (n, total) => s.post('/bills', { providerId: provider.id, contractId: contract.id, billNumber: n, periodStart: addDays(d, -40), periodEnd: addDays(d, -10), issueDate: addDays(d, -9), dueDate: date, totalAmount: total, currency: 'EUR' });
  const catOut = s.leaf('EXPENSE', 3);
  const catIn = s.leaf('INCOME', 0);
  const rule = await s.post('/recurring', { name: 'Cobranca U4', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: Number(date.slice(8)), startDate: date, expectedAmount: '300.00', toleranceDays: 30 });
  const charges = async () => (await s.get(`/calendar?from=${date}&to=${date}`)).events.filter((e) => e.title.includes('Cobranca U4')).map((e) => e.status);
  const billM = await mkBill('BM', '300.00');
  const billI = await mkBill('BI', '120.00');
  const items = async () => (await s.get('/transactions?limit=200')).items.map((t) => ({ id: t.id, kind: t.kind, description: t.description, amount: t.amount, category: t.category?.name ?? null, merchant: t.merchant }));
  const balances = async () => Object.fromEntries((await s.get('/accounts')).map((a) => [a.name, a.balance]));
  const paymentsOf = async (bill) => (await s.get(`/bills/${bill.id}/audit`)).payments.map((p) => p.description);

  // (a) manual originals, with category, merchant, bill payment and expected charge.
  await s.post('/transactions/expense', { accountId: A.id, categoryId: catOut.id, amount: '300.00', currency: 'EUR', date, description: 'Manual saida', merchantName: 'Loja Sintetica' });
  await s.post('/transactions/income', { accountId: B.id, categoryId: catIn.id, amount: '300.00', currency: 'EUR', date, description: 'Manual entrada' });
  const manualOut = (await items()).find((t) => t.description === 'Manual saida');
  await s.post(`/bills/${billM.id}/payments`, { transactionId: manualOut.id });
  const charge = (await s.get('/recurring')).find((r) => r.id === rule.id).nextCharges.find((c) => c.dueDate === date);
  await s.post(`/recurring/charges/${charge.id}/match`, { transactionId: manualOut.id });

  await ui.login();
  const out = {};
  const snapshot = async (bill) => ({ transactions: await items(), balances: await balances(), billPayments: await paymentsOf(bill), charge: await charges() });
  out.manualBefore = await snapshot(billM);

  const pairOnce = async (who, shot) => {
    await ui.nav('Conciliar', 1500);
    const card = await ui.text();
    if (shot) await ui.shot(shot);
    const since = ui.proxy.log.length;
    await ui.run(`const c = all('main .stack > .card').find((e) => e.textContent.includes(${JSON.stringify(who)})); button('Confirmar: é uma transferência', null) && [...c.querySelectorAll('button')][0].click()`);
    await ui.sleep(1800);
    return {
      screenBefore: card,
      dialogAfterClick: await ui.run(`return !!document.querySelector('dialog[open]')`),
      requests: ui.proxy.mutations(since).map((e) => `${e.method} ${e.url} ${e.upstream}`),
      messagesAfter: await ui.messages(),
      screenAfter: await ui.text(),
    };
  };
  const cancelTransfer = async () => {
    await ui.nav('Transações', 1500);
    await ui.click('Anular Transferência', { wait: 500 });
    const dialog = await ui.run(`return norm(document.querySelector('dialog[open]')?.innerText)`);
    await ui.type('Motivo', 'engano no emparelhamento', 'dialog[open]');
    await ui.click('Anular movimento', { scope: 'dialog[open]', wait: 1800 });
    return { dialog };
  };

  out.manualPair = await pairOnce('Manual saida', 'u4-conciliar.png');
  out.manualPaired = await snapshot(billM);
  out.manualCancel = await cancelTransfer();
  out.manualCancelled = await snapshot(billM);
  await ui.shot('u4-depois-de-anular.png');
  await ui.nav('Conciliar', 1500);
  out.candidatesAfterCancel = (await s.get('/transfers/candidates')).candidates.length;

  // Recovery (a): type both again, relink the bill and the expected charge, all on screen.
  await ui.nav('Transações', 1200);
  await ui.click('Despesa', { scope: '.page-header' });
  await ui.type('Valor', '300,00'); await ui.type('Descrição', 'Manual saida'); await ui.choose('Categoria', catOut.path, 'main form');
  await ui.choose('Pago com', 'Conta Ordem'); await ui.set('Data', date, 'main form'); await ui.type('Estabelecimento', 'Loja Sintetica');
  await ui.click('Guardar', { scope: 'main form', wait: 1500 });
  await ui.click('Receita', { scope: '.page-header' });
  await ui.type('Valor', '300,00'); await ui.type('Descrição', 'Manual entrada', 'main form'); await ui.choose('Categoria', catIn.path, 'main form');
  await ui.choose('Conta', 'Conta Poupanca', 'main form'); await ui.set('Data', date, 'main form');
  await ui.click('Guardar', { scope: 'main form', wait: 1500 });
  const relink = async (billTotal, debit) => {
    await ui.nav('Contratos', 1200);
    await ui.click('Conferir', { wait: 1200 });
    await ui.choose('Com fatura', billTotal); await ui.sleep(1200);
    await ui.choose('Ligar um débito', debit);
    await ui.click('Ligar débito', { wait: 1500 });
    return ui.messages();
  };
  out.manualRelinkMessages = await relink('300', 'Manual saida');
  await ui.nav('Calendário', 1800);
  try {
    await ui.run(`const b = all('main button, main a').find((e) => nameOf(e).includes('Cobranca U4') || norm(e.textContent).includes('Cobranca U4')); b.click()`);
    await ui.sleep(1200);
    await ui.choose('Já foi pago', 'Manual saida');
    await ui.click('Ligar ao pagamento', { wait: 1500 });
    out.manualChargeRelink = 'feito no ecrã Calendário';
  } catch (error) {
    out.manualChargeRelink = `falhou: ${String(error.message).split('\n')[0]}; ecrã: ${(await ui.text()).slice(0, 600)}`;
  }
  out.manualRecovered = await snapshot(billM);

  // (b) imported originals: two CSV statements (setup through the API), one debit paying a bill.
  const mapping = { date: 'Data', description: 'Descricao', amount: 'Valor', dateFormat: 'ISO', decimalSeparator: '.' };
  const csvA = `Data;Descricao;Valor\n${date};Importado saida;-120.00\n`;
  const csvB = `Data;Descricao;Valor\n${date};Importado entrada;120.00\n`;
  const importApi = async (account, content, filename, categoryId) => {
    const preview = await s.post('/imports', { accountId: account.id, filename, content, mapping });
    return s.post(`/imports/${preview.batchId}/confirm`, { selections: [{ recordId: preview.records[0].id, categoryId }] });
  };
  await importApi(A, csvA, 'a.csv', catOut.id);
  await importApi(B, csvB, 'b.csv', catIn.id);
  const importedOut = (await items()).find((t) => t.description === 'Importado saida');
  await s.post(`/bills/${billI.id}/payments`, { transactionId: importedOut.id });
  await ui.go('/');
  out.importedBefore = await snapshot(billI);
  out.importedPair = await pairOnce('Importado saida');
  out.importedCancel = await cancelTransfer();
  out.importedCancelled = await snapshot(billI);

  const importOnScreen = async (accountName, content, filename, category) => {
    await ui.nav('Importar', 1500);
    await ui.choose('Conta', accountName);
    await ui.run(`const i = document.querySelector('#imp-file'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(filename)}, { type: 'text/csv' })); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true }))`);
    await ui.sleep(900);
    await ui.choose('Data', 'Data', 'main form');
    await ui.choose('Formato da data', 'Ano-Mês-Dia', 'main form');
    await ui.run(`all('main form input[type=radio]').find((e) => nameOf(e).includes('Uma coluna com sinal')).click()`);
    await ui.sleep(300);
    await ui.run(`setValue(document.querySelector('#map-desc'), 'Descricao'); setValue(document.querySelector('#map-amount'), 'Valor'); setValue(document.querySelector('#map-decimal'), '.')`);
    await ui.sleep(200);
    await ui.run(`const b = all('main form button[type=submit]')[0]; b.click()`);
    await ui.sleep(2000);
    const preview = await ui.text();
    await ui.run(`const c = all('main table input[type=checkbox]')[0]; if (c && !c.checked) c.click()`);
    await ui.sleep(300);
    await ui.choose('Categoria da linha', category);
    await ui.click('Importar 1', { wait: 2000 });
    return { preview: preview.slice(preview.indexOf('Linha'), preview.indexOf('Linha') + 300), messages: await ui.messages() };
  };
  out.importedRecoveryA = await importOnScreen('Conta Ordem', csvA, 'a.csv', catOut.path);
  out.importedRecoveryB = await importOnScreen('Conta Poupanca', csvB, 'b.csv', catIn.path);
  out.importedRelinkMessages = await relink('120', 'Importado saida');
  out.importedRecovered = await snapshot(billI);
  // A further load of the same statement must see the recovered line as already imported.
  const again = await s.post('/imports', { accountId: A.id, filename: 'a.csv', content: csvA, mapping });
  out.reloadAfterRecovery = again.records.map((r) => r.verdict);

  evidence('U4.json', out);
  const brief = (x) => ({ tx: x.transactions.map((t) => `${t.kind} ${t.description} ${t.amount} [${t.category ?? '-'}]${t.merchant ? ' @' + t.merchant : ''}`), balances: x.balances, billPayments: x.billPayments, charge: x.charge });
  for (const key of Object.keys(out)) console.log(key, JSON.stringify(out[key]?.transactions ? brief(out[key]) : key.endsWith('Pair') ? { ...out[key], screenBefore: out[key].screenBefore.slice(0, 400), screenAfter: out[key].screenAfter.slice(0, 250) } : out[key]));
  const originalsBack = out.manualCancelled.transactions.some((t) => t.description === 'Manual saida');
  return !out.manualPair.dialogAfterClick && out.manualPair.requests.length === 1 && !originalsBack;
}, { shots: '.', timeoutMs: 200_000 });
