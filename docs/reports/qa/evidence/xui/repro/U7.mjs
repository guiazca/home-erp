// U7: an account or meal card without movements cannot save edits from the web. Fresh database. arg: API base URL.
// Both are created ON SCREEN. Controls: the same edit with a movement; workaround: retype the opening balance.
import { main, evidence, today } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const out = {};
  await ui.login();
  const puts = (since) => ui.proxy.mutations(since).filter((e) => e.method === 'PATCH').map((e) => ({ url: e.url.replace(/[0-9a-f-]{36}/, ':id'), body: e.body, status: e.upstream }));

  await ui.nav('Contas', 1000);
  await ui.click('Nova conta'); await ui.type('Nome', 'Nova sem movimentos'); await ui.type('Saldo inicial', '250,00');
  await ui.click('Criar conta', { wait: 1500 });
  const editAccount = async (newName) => {
    await ui.run(`const r = all('main tbody tr').find((e) => e.textContent.includes('Nova sem movimentos') || e.textContent.includes('Renomeada')); [...r.querySelectorAll('button')].find((b) => nameOf(b) === 'Editar').click()`);
    await ui.sleep(600);
    await ui.type('Nome', newName, 'main form');
    const balance = await ui.fieldState('Saldo inicial');
    const since = ui.proxy.log.length;
    await ui.click('Guardar', { scope: 'main form', wait: 1500 });
    return { openingBalanceField: balance, requests: puts(since), editorStillOpen: !!(await ui.buttonState('Guardar', 'main form')), messages: await ui.messages(), storedNames: (await s.get('/accounts')).map((a) => a.name) };
  };
  out.account = await editAccount('Renomeada 1');
  await ui.shot('u7-conta.png');
  // Workaround a person might find: overwrite the opening balance with two decimals.
  await ui.type('Saldo inicial', '250,00', 'main form');
  let since = ui.proxy.log.length;
  await ui.click('Guardar', { scope: 'main form', wait: 1500 });
  out.accountWorkaround = { requests: puts(since), stored: (await s.get('/accounts')).map((a) => [a.name, a.openingBalance]) };
  // Control: with one movement the balance field disappears and the edit saves.
  const acc = (await s.get('/accounts'))[0];
  await s.post('/transactions/expense', { accountId: acc.id, categoryId: s.leaf('EXPENSE').id, amount: '1.00', currency: 'EUR', date: today(), description: 'Movimento' });
  await ui.go('/contas');
  out.accountControl = await editAccount('Renomeada 2');

  await ui.nav('Cartões alimentação', 1200);
  await ui.click('Novo cartão'); await ui.type('Nome', 'Vale sem movimentos');
  await ui.click('Criar cartão', { wait: 1500 });
  const openCard = async () => {
    await ui.run(`const b = all('main table button')[0]; if (b.getAttribute('aria-pressed') !== 'true') b.click()`);
    await ui.sleep(700);
    await ui.click('Editar', { wait: 700 });
  };
  const saveCard = async (newName) => {
    await openCard();
    await ui.type('Nome', newName, 'main form');
    const balance = await ui.fieldState('Saldo inicial');
    const since = ui.proxy.log.length;
    await ui.click('Guardar', { scope: 'main form', wait: 1500 });
    return { openingBalanceField: balance, requests: puts(since), editorStillOpen: !!(await ui.buttonState('Guardar', 'main form')), messages: await ui.messages(), storedNames: (await s.get('/benefit-cards')).cards.map((c) => c.name) };
  };
  out.card = await saveCard('Vale renomeado 1');
  await ui.shot('u7-vale.png');
  await ui.type('Saldo inicial', '0', 'main form');
  since = ui.proxy.log.length;
  await ui.click('Guardar', { scope: 'main form', wait: 1500 });
  out.cardWorkaround = { requests: puts(since), stored: (await s.get('/benefit-cards')).cards.map((c) => [c.name, c.openingBalance]) };
  const benefit = (await s.get('/benefit-cards')).cards[0];
  await s.post(`/benefit-cards/${benefit.id}/top-ups`, { amount: '10.00', date: today(), idempotencyKey: 'qa-u7-topup-0001' });
  await ui.go('/beneficios');
  out.cardControl = await saveCard('Vale renomeado 2');

  evidence('U7.json', out);
  console.log(JSON.stringify(out, null, 1));
  return out.account.requests.length === 0 && out.card.requests.length === 0;
}, { shots: '.' });
