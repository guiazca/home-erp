// UI-013 (WCAG 2.4.3): keyboard focus is dropped to <body> after login, after saving a form and when Escape
// closes the narrow-screen menu. Run against the BUILT app or the dev server.
import { run, setup, browser, open, press, setField, pickFirst, button, finish, WEB, PW } from './_common.mjs';
import { openBrowser } from '../lib/drv.mjs';
run(async () => {
  const { email } = await setup();
  const b = await openBrowser({ width: 1280, height: 900 }); const active = () => b.evaluate(`document.activeElement === document.body ? 'BODY' : document.activeElement.tagName + ' ' + document.activeElement.textContent.trim().slice(0, 30)`);
  await b.goto(WEB + '/'); await b.waitFor(`document.querySelector('#email')`);
  await b.fill('Email', email); await b.fill('Palavra-passe', PW); await b.evaluate(`document.querySelector('#password').focus()`); await b.key('Enter'); await b.waitFor(`document.querySelector('.sidebar')`); await b.sleep(1200);
  const out = { afterLogin: await active() };
  await open(b, '/transacoes'); await press(b, 'Despesa'); await setField(b, 'Valor', '1,00'); await setField(b, 'Descrição', 'foco'); await pickFirst(b, 'Categoria'); await pickFirst(b, 'Pago com');
  await b.evaluate(`[...document.querySelectorAll('main form button')].find((x) => x.textContent === 'Guardar').focus()`); await b.key('Enter'); await b.sleep(1800);
  out.afterSave = await active(); out.successAnnouncement = await b.evaluate(`[...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].map((e) => e.textContent).join('|')`);
  await b.viewport(390, 760); await open(b, '/'); await b.evaluate(`document.querySelector('.nav-toggle').focus()`); await b.key('Enter'); await b.sleep(300);
  await b.key('Escape'); await b.sleep(200); out.escapeOnMenuButtonCloses = (await b.evaluate(`document.querySelector('.nav-toggle').getAttribute('aria-expanded')`)) === 'false';
  await b.key('Tab'); await b.key('Escape'); await b.sleep(300); out.focusAfterEscapeInMenu = await active();
  void button;
  await finish(b, out.afterLogin === 'BODY' || out.afterSave === 'BODY' || out.focusAfterEscapeInMenu === 'BODY', out);
});
