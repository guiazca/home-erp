// U2: "1.234" typed as an amount is saved as 1.234 (and "2.500" as 2.5) without warning. Fresh database. arg: API base URL.
import { main, evidence, today, addDays } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const acc = await s.account('Conta Ordem', { openingBalance: '10000.00' });
  const provider = await s.post('/providers', { name: 'Fornecedor Sintetico', serviceType: 'electricity', country: 'PT' });
  const contract = await s.post('/contracts', { providerId: provider.id, name: 'Contrato Luz', currency: 'EUR', startDate: addDays(today(), -300), frequency: 'MONTHLY' });
  const d = today();
  const bill = (n, total) => s.post('/bills', { providerId: provider.id, contractId: contract.id, billNumber: n, periodStart: addDays(d, -40), periodEnd: addDays(d, -10), issueDate: addDays(d, -9), dueDate: d, totalAmount: total, currency: 'EUR' });
  const expense = (description, amount) => s.post('/transactions/expense', { accountId: acc.id, categoryId: s.leaf('EXPENSE').id, amount, currency: 'EUR', date: d, description });
  // For the split: one bill and a larger debit. For the settlement: a paid bill whose money came back.
  const splitBill = await bill('SPLIT-1', '1500.00');
  await expense('Debito conjunto', '3000.00');
  const paidBill = await s.post('/bills', { providerId: provider.id, contractId: contract.id, billNumber: 'SETTLE-1', periodStart: addDays(d, -80), periodEnd: addDays(d, -50), issueDate: addDays(d, -49), dueDate: addDays(d, -30), totalAmount: '2000.00', currency: 'EUR' });
  await expense('Pagamento SETTLE', '2000.00');
  const tx = (await s.get('/transactions?limit=100')).items;
  const settleDebit = tx.find((t) => t.description === 'Pagamento SETTLE');
  await s.post(`/bills/${paidBill.id}/payments`, { transactionId: settleDebit.id });
  await s.post('/transactions/income', { accountId: acc.id, categoryId: s.leaf('INCOME').id, amount: '2000.00', currency: 'EUR', date: d, description: 'Devolucao fornecedor' });
  const credit = (await s.get('/transactions?limit=100&kind=INCOME')).items[0];
  await s.post('/refunds/links', { creditTransactionId: credit.id, allocations: [{ expenseTransactionId: settleDebit.id, amount: '2000.00' }] });

  await ui.login();
  const out = {};
  const last = (since) => ui.proxy.mutations(since).map((e) => ({ req: `${e.method} ${e.url.replace('/api/v1', '').replace(/[0-9a-f-]{36}/g, ':id')}`, body: e.body, status: e.upstream }));

  // Control: expense form with the same text.
  await ui.nav('Transações');
  await ui.click('Despesa', { scope: '.page-header' });
  await ui.type('Valor', '1.234'); await ui.type('Descrição', 'Controlo despesa');
  await ui.choose('Categoria', ' / '); await ui.choose('Pago com', 'Conta Ordem');
  let since = ui.proxy.log.length;
  await ui.click('Guardar', { scope: 'form' });
  out.control = { field: await ui.fieldState('Valor'), requests: last(since) };

  // 1. Bill total.
  await ui.nav('Contas de serviços');
  await ui.click('Registar fatura', { wait: 600 });
  await ui.set('Início do período', addDays(d, -9)); await ui.set('Fim do período', d);
  await ui.type('Total', '1.234'); await ui.type('N.º da fatura', 'UI-1234');
  const billWarnings = await ui.messages();
  since = ui.proxy.log.length;
  await ui.click('Registar fatura', { scope: 'form', wait: 1500 });
  const rows = await ui.run(`return all('main table tbody tr').map((r) => norm(r.innerText))`);
  const history = await s.get(`/bills/history/${provider.id}`);
  const billControls = await ui.run(`return all('main button, main a').map(nameOf)`);
  await ui.shot('u2-bill.png');
  out.billTotal = { messagesBeforeSave: billWarnings, requests: last(since), stored: history.map((b) => b.totalAmount), screenRows: rows, controlsOnScreen: billControls };
  // There is no way to correct or delete a bill: neither on screen nor in the API.
  const openApi = await (await fetch(`${s.origin}/api/docs-json`)).json();
  out.billRoutes = Object.entries(openApi.paths).filter(([p]) => p.startsWith('/api/v1/bills')).map(([p, v]) => `${Object.keys(v).join(',').toUpperCase()} ${p}`);

  // 2. Recurrence amount.
  await ui.nav('Recorrências');
  await ui.click('Nova recorrência');
  await ui.type('Nome', 'Renda UI'); await ui.type('Valor esperado', '2.500');
  since = ui.proxy.log.length;
  await ui.click('Criar recorrência', { wait: 1500 });
  const rules = await s.get('/recurring');
  out.recurrence = { requests: last(since), stored: rules.map((r) => [r.name, r.expectedAmount]), screen: (await ui.run(`return all('main table tbody tr').map((r) => norm(r.innerText))`)).slice(0, 3), editable: !!(await ui.buttonState('Editar')) };

  // 3. Split of a debit between bills.
  await ui.nav('Contratos');
  await ui.click('Conferir', { wait: 1200 });
  await ui.choose('Com fatura', '1500');  // option label carries the amount
  await ui.sleep(900);
  await ui.choose('Ligar um débito', 'Debito conjunto');
  await ui.type('Valor para esta fatura', '1.234');
  const shareField = await ui.fieldState('Valor para esta fatura');
  since = ui.proxy.log.length;
  await ui.click('Ligar débito', { wait: 1500 });
  out.split = { field: shareField, requests: last(since), screen: (await ui.run(`return all('.spread .small').map((e) => norm(e.textContent))`)).filter((t) => t.includes('Debito conjunto')), unlinkOffered: !!(await ui.buttonState('Desligar')) };
  await ui.shot('u2-split.png');

  // 4. Settlement of money returned on a paid bill.
  await ui.choose('Com fatura', '2000');
  await ui.sleep(1200);
  await ui.type('Valor a regularizar', '1.234');
  const settleField = await ui.fieldState('Valor a regularizar');
  since = ui.proxy.log.length;
  await ui.click('O fornecedor reduziu a fatura');
  const dialog = await ui.run(`return norm(document.querySelector('dialog[open]')?.innerText)`);
  await ui.shot('u2-settlement-dialog.png');
  await ui.click('Confirmar', { scope: 'dialog[open]', wait: 1500 });
  const detail = await s.get(`/bills/${paidBill.id}/settlement`);
  out.settlement = { field: settleField, dialog, requests: last(since), stored: { reduced: detail.reduced, pending: detail.pending, adjustments: detail.adjustments.map((a) => a.amount) }, screen: await ui.run(`return all('section[aria-label^="Valores"] li').map((e) => norm(e.textContent))`) };

  evidence('U2.json', out);
  console.log(JSON.stringify(out, null, 1));
  void splitBill;
  return out.billTotal.stored.includes('1.234000');
}, { shots: '.' });
