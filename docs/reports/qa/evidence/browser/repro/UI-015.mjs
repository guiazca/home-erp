// UI-015: the profile says the preferred currency is "suggested when creating accounts and cards"; neither uses it,
// and the new credit-card form has no currency field (always the household base currency).
import { run, setup, browser, open, press, setField, button, finish } from './_common.mjs';
run(async () => {
  const { must } = await setup();
  await must('PATCH', '/profile', { preferences: { currency: 'BRL' } });
  const b = await browser();
  await open(b, '/perfil'); const hint = await b.evaluate(`document.querySelector('main').innerText.includes('Sugerida ao criar contas e cartões')`);
  await open(b, '/contas'); await press(b, 'Nova conta'); const accountDefault = await b.run(`return field('Moeda').value`);
  await open(b, '/cartoes'); await press(b, 'Novo cartão'); const cardCurrencyField = await b.run(`return Boolean(field('Moeda'))`);
  await setField(b, 'Nome', 'Cartão Repro'); await b.mouseClick(button('Criar cartão')); await b.sleep(1500);
  const stored = (await must('GET', '/cards')).find((c) => c.name === 'Cartão Repro')?.currency;
  await finish(b, hint && accountDefault !== 'BRL' && stored !== 'BRL', { hint, preference: 'BRL', accountDefault, cardCurrencyField, cardStored: stored });
});
