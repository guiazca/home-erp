// UI-017: the year of the annual report cannot be edited by typing (Backspace is undone; typing over it gives a 7-digit year).
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  await setup();
  const b = await browser(); await open(b, '/relatorio-anual');
  const year = () => b.run(`return field('Ano').value`); const before = await year();
  await b.mouseClick(`document.querySelector('#ann-year')`);
  for (const type of ['keyDown', 'keyUp']) await b.send('Input.dispatchKeyEvent', { type, key: 'End', code: 'End', windowsVirtualKeyCode: 35 });
  await b.key('Backspace'); await b.sleep(200); const afterBackspace = await year();
  await open(b, '/relatorio-anual'); await b.mouseClick(`document.querySelector('#ann-year')`, 3); await b.typeText('2025'); await b.sleep(1500);
  const afterTyping = await year();
  await finish(b, afterBackspace === before || afterTyping !== '2025', { before, afterBackspace, typed: '2025', afterTyping, alerts: await b.evaluate(`[...document.querySelectorAll('main [role=alert]')].map((e) => e.textContent)`) });
});
