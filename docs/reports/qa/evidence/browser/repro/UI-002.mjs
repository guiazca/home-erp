// UI-002: fields without client validation accept "1.234" (pt thousands separator) and store 1.234.
import { run, setup, browser, open, press, setField, button, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  const prov = await must('POST', '/providers', { name: 'Fornecedor Repro', serviceType: 'electricity' });
  const b = await browser(); const stored = {};
  await open(b, '/servicos'); await press(b, 'Registar fatura');
  await setField(b, 'Início do período', '2026-10-01'); await setField(b, 'Fim do período', '2026-10-31'); await setField(b, 'Total', '1.234'); await setField(b, 'Consumo (opcional)', '2.500');
  await b.mouseClick(button('Registar fatura', 'document.querySelector("main form")')); await b.sleep(1500);
  const bill = (await must('GET', `/bills/history/${prov.id}`))[0];
  stored.billTotal = bill?.totalAmount ?? null; stored.billConsumption = bill?.consumption ?? null;
  stored.billTotalShownOnScreen = await b.evaluate(`document.querySelector('main table tbody tr')?.cells[1].textContent ?? null`);
  await open(b, '/recorrencias'); await press(b, 'Nova recorrência'); await setField(b, 'Nome', 'Renda Repro'); await setField(b, 'Valor esperado', '1.234');
  await b.mouseClick(button('Criar recorrência')); await b.sleep(1500);
  stored.recurringExpectedAmount = (await must('GET', '/recurring')).find((r) => r.name === 'Renda Repro')?.expectedAmount ?? null;
  // Control: the same text in a field that has a pattern is refused by the browser.
  await open(b, '/transacoes'); await press(b, 'Despesa'); await setField(b, 'Valor', '1.234');
  stored.expenseFieldValid = await b.evaluate(`document.querySelector('#e-amount').validity.valid`);
  const wrong = [stored.billTotal, stored.recurringExpectedAmount].filter((v) => v !== null && /^1\.234/.test(v));
  await finish(b, wrong.length > 0, { typed: '1.234', stored });
});
