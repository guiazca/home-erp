// UI-009: a read-only user is offered write actions; on "Precisa de atenção" the 403 is swallowed (no message at all).
import { run, setup, browser, open, button, finish, API, PW } from './_common.mjs';
import { createClient } from '../lib/client.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  const prov = await must('POST', '/providers', { name: 'Fornecedor Repro', serviceType: 'electricity' });
  const contract = await must('POST', '/contracts', { providerId: prov.id, name: 'Contrato Repro', priceType: 'FIXED', contractedAmount: '50.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01', toleranceAmount: '0' });
  const bill = await must('POST', '/bills', { providerId: prov.id, contractId: contract.id, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-10-31', dueDate: '2026-11-10', totalAmount: '90.00', currency: 'EUR' });
  await must('POST', `/bills/${bill.id}/audit`);
  void expense; void account;
  const invite = await must('POST', '/invites', { email: 'repro-leitor@exemplo.local', role: 'VIEWER' });
  await createClient(API).post('/auth/register', { email: 'repro-leitor@exemplo.local', password: PW, displayName: 'Leitor Sintético', inviteToken: invite.token });
  const b = await browser('repro-leitor@exemplo.local');
  await open(b, '/transacoes'); const offeredTx = await b.evaluate(`[...document.querySelectorAll('main button:not(:disabled)')].map((e) => e.textContent.trim())`);
  await open(b, '/atencao');
  const results = [];
  for (const t of ['Verificar agora', 'Resolvido', 'Adiar 7 dias', 'Ignorar']) {
    const mark = b.net.length; await b.mouseClick(button(t)); await b.sleep(1500);
    results.push({ action: t, status: b.net.slice(mark).find((n) => n.method !== 'GET')?.status, messages: await b.evaluate(`[...document.querySelectorAll('main [role=alert]')].map((e) => e.textContent)`) });
  }
  await finish(b, results.some((r) => r.status === 403 && r.messages.length === 0), { writeButtonsOfferedOnTransactions: offeredTx.slice(0, 5), inbox: results });
});
