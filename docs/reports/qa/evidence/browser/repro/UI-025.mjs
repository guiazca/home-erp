// UI-025 (statement import, UX only): after changing step, focus goes to <body> and nothing is announced; the final
// button is disabled with no text saying a category is missing.
import { run, setup, browser, open, finish } from './_common.mjs';
import { writeFileSync, mkdirSync } from 'node:fs'; import { join } from 'node:path';
run(async () => {
  await setup();
  const dir = new URL('../out/csv', import.meta.url).pathname; mkdirSync(dir, { recursive: true }); const file = join(dir, 'ui025.csv'); writeFileSync(file, 'Data;Descrição;Débito;Crédito\n10/11/2026;Supermercado Fictício;12,34;\n');
  const b = await browser(); await open(b, '/importar');
  await b.run(`const s = field('Conta'); setValue(s, s.options[1].value)`); await b.send('DOM.enable', {});
  const { root } = await b.send('DOM.getDocument', {}); const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#imp-file' });
  await b.send('DOM.setFileInputFiles', { nodeId, files: [file] }); await b.sleep(1200);
  await b.run(`document.querySelector('main form').requestSubmit()`); await b.sleep(2000);
  const afterStep = await b.evaluate(`({ step: document.querySelector('main h2')?.textContent, focus: document.activeElement.tagName, live: document.querySelectorAll('main [aria-live], main [role=status]').length })`);
  await b.mouseClick(`document.querySelector('main tbody input[type=checkbox]')`); await b.sleep(400);
  const final = await b.evaluate(`({ disabled: [...document.querySelectorAll('main button')].at(-1).disabled, reason: /escolha a categoria|falta a categoria|sem categoria/i.test(document.querySelector('main .spread:last-of-type')?.innerText ?? '') })`);
  await finish(b, afterStep.focus === 'BODY' && final.disabled && !final.reason, { afterStep, final });
});
