// UI-008: the debit picker used to link a bill only offers the 200 newest expenses; older debits cannot be linked.
import { run, setup, browser, open, press, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  const prov = await must('POST', '/providers', { name: 'Fornecedor Repro', serviceType: 'electricity' });
  const contract = await must('POST', '/contracts', { providerId: prov.id, name: 'Contrato Repro', priceType: 'FIXED', contractedAmount: '50.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', toleranceAmount: '0' });
  await must('POST', '/bills', { providerId: prov.id, contractId: contract.id, periodStart: '2026-08-01', periodEnd: '2026-08-31', issueDate: '2026-08-31', dueDate: '2026-09-10', totalAmount: '50.00', currency: 'EUR' });
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '50.00', currency: 'EUR', date: '2026-09-10', description: 'DEBITO DA FATURA DE AGOSTO' });
  for (let i = 0; i < 205; i++) await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '1.00', currency: 'EUR', date: '2026-11-10', description: `Linha ${i}` });
  const b = await browser(); await open(b, '/contratos'); await press(b, 'Conferir cobranças');
  await b.run(`const s = field('Com fatura'); setValue(s, s.options[1].value)`); await b.sleep(1500);
  const ui = await b.run(`const s = field('Ligar um débito'); return { options: s.options.length - 1, hasBillDebit: [...s.options].some((o) => o.text.includes('DEBITO DA FATURA')), searchField: Boolean(document.querySelector('main input[type=search]')) }`);
  await finish(b, !ui.hasBillDebit, { expenses: 206, ui });
});
