// UI-027: an account (and a meal card) WITHOUT movements cannot be edited: the opening balance is prefilled with six
// decimals ("1000.000000"), which fails the field's own pattern, so the browser blocks every save.
import { run, setup, browser, open, press, setField, button, finish } from './_common.mjs';
run(async () => {
  const { must } = await setup(); // fresh account, no movements
  await must('POST', '/benefit-cards', { name: 'Refeição Repro', currency: 'EUR', openingBalance: '50.00', openingBalanceDate: '2026-01-01' });
  const b = await browser(); const out = {};
  const attempt = async (label, openEditor, nameLabel, balanceId, read) => {
    await openEditor(); const balance = await b.evaluate(`(() => { const e = document.querySelector('#${balanceId}'); return e ? { value: e.value, pattern: e.pattern, valid: e.validity.valid } : null; })()`);
    await setField(b, nameLabel, label + ' renomeada'); const mark = b.net.length;
    await b.mouseClick(`[...document.querySelector('#${balanceId}').closest('form').querySelectorAll('button[type=submit]')][0]`); await b.sleep(1500);
    out[label] = { balance, writeRequestsSent: b.net.slice(mark).filter((n) => n.method !== 'GET').map((n) => `${n.method} ${n.status}`), validationMessage: await b.evaluate(`document.querySelector('#${balanceId}')?.validationMessage ?? null`), appMessages: await b.evaluate(`[...document.querySelectorAll('main [role=alert]')].map((e) => e.textContent)`), nameStored: await read() };
    await b.viewShot(new URL(`../evidence/ui027-${balanceId}.png`, import.meta.url).pathname);
  };
  await attempt('conta', async () => { await open(b, '/contas'); await press(b, 'Editar'); }, 'Nome', 'ae-balance', async () => (await must('GET', '/accounts')).find((a) => a.type === 'CHECKING').name);
  await attempt('cartão alimentação', async () => { await open(b, '/beneficios'); await press(b, 'Refeição Repro'); await press(b, 'Editar', 'document.querySelector("main section[aria-label]")'); }, 'Nome', 'bc-opening', async () => JSON.stringify((await must('GET', '/benefit-cards')).cards.map((c) => c.name)));
  const blocked = Object.values(out).filter((r) => r.writeRequestsSent.length === 0);
  void button;
  await finish(b, blocked.length > 0, out);
});
