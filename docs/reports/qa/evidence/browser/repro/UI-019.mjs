// UI-019: pairing two movements as a transfer happens on ONE click, with no confirmation and no unpair; cancelling the
// resulting transfer does NOT bring the two originals back, and they can no longer be seen or reactivated.
import { run, setup, browser, open, button, finish, inconclusive } from './_common.mjs';
run(async () => {
  const { c, must, expense, income, account } = await setup();
  const other = await must('POST', '/accounts', { name: 'Poupança', kind: 'ASSET', type: 'SAVINGS', currency: 'EUR', openingBalance: '0.00', openingBalanceDate: '2026-01-01' });
  const today = new Date().toISOString().slice(0, 10);
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '77.00', currency: 'EUR', date: today, description: 'Saida', merchantName: 'Senhorio Ficticio' });
  await must('POST', '/transactions/income', { accountId: other.id, categoryId: income[0].id, amount: '77.00', currency: 'EUR', date: today, description: 'Entrada' });
  const balances = async () => (await must('GET', '/accounts')).map((a) => `${a.name}=${a.balance}`).sort();
  const before = await balances();
  const b = await browser(); await open(b, '/conciliacao');
  const mark = b.net.length; await b.mouseClick(button('Confirmar: é uma transferência')); await b.sleep(1500);
  const pairStatus = b.net.slice(mark).find((n) => n.url.endsWith('/transfers/pair'))?.status; if (pairStatus !== 201) inconclusive('o emparelhamento não ocorreu: ' + pairStatus);
  const ui = await b.evaluate(`({ dialog: Boolean(document.querySelector('dialog[open]')), unpairOffered: /desfazer|separar|anular o emparelhamento/i.test(document.querySelector('main').innerText) })`);
  const transfer = (await must('GET', '/transactions?limit=50')).items.find((t) => t.kind === 'TRANSFER'); await must('DELETE', `/transactions/${transfer.id}`, { reason: 'emparelhamento errado' });
  const afterCancel = await balances(); const list = (await must('GET', '/transactions?limit=50')).items.map((t) => t.description);
  const csv = (await c.get('/reports/export/transactions?from=2026-01-01&to=2027-12-31&mode=simple')).text;
  await finish(b, !ui.dialog && !ui.unpairOffered && JSON.stringify(afterCancel) !== JSON.stringify(before) && list.length === 0, { ...ui, balancesBefore: before, balancesAfterCancellingTheTransfer: afterCancel, listAfterCancel: list, exportStillHasOriginals: /Saida|Entrada/.test(csv) });
});
