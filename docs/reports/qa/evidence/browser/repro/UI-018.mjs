// UI-018: lost update. A stale account editor saves only a new name and silently restores the old notes over newer
// ones written meanwhile by another session. The account has one movement (otherwise UI-027 blocks the save).
// Exit 2 when the UI never saved: that is inconclusive, not "absent".
import { run, setup, browser, open, press, setField, finish, inconclusive } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '1.00', currency: 'EUR', date: '2026-11-10', description: 'movimento' });
  await must('PATCH', `/accounts/${account.id}`, { notes: 'notas antigas' });
  const b = await browser(); await open(b, '/contas'); await press(b, 'Editar'); // stale copy is now open
  await must('PATCH', `/accounts/${account.id}`, { notes: 'NOTAS NOVAS escritas noutro separador' }); // the other session
  await setField(b, 'Nome', 'Conta renomeada'); const mark = b.net.length; await press(b, 'Guardar'); await b.sleep(1500);
  const patch = b.net.slice(mark).find((n) => n.method === 'PATCH');
  const after = (await must('GET', '/accounts')).find((a) => a.id === account.id);
  if (!patch || after.name !== 'Conta renomeada') inconclusive(`a interface não gravou (pedido: ${patch?.status ?? 'nenhum'}, nome: ${after.name})`);
  const alerts = await b.evaluate(`[...document.querySelectorAll('main [role=alert]')].map((e) => e.textContent)`);
  await finish(b, after.notes === 'notas antigas', { patchBody: patch.body, status: patch.status, name: after.name, notesAfter: after.notes, alerts });
});
