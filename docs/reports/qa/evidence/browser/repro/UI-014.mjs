// UI-014 (WCAG 3.3.1): a rejected value gives a generic message that does not say which field is wrong, and no field is marked.
import { run, setup, browser, open, press, setField, button, finish } from './_common.mjs';
run(async () => {
  await setup();
  const b = await browser(); await open(b, '/recorrencias'); await press(b, 'Nova recorrência');
  await setField(b, 'Nome', 'Renda'); await setField(b, 'Valor esperado', '1.234,56');
  await b.mouseClick(button('Criar recorrência')); await b.sleep(1500);
  const ui = await b.evaluate(`({ alert: document.querySelector('main [role=alert]')?.textContent ?? '', invalidMarked: document.querySelectorAll('[aria-invalid=true]').length, describedByError: [...document.querySelectorAll('main input')].some((i) => (i.getAttribute('aria-describedby') ?? '').includes('error')) })`);
  await finish(b, ui.alert.trim() === 'Um ou mais campos são inválidos.' && ui.invalidMarked === 0, ui);
});
