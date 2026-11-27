// UI-001: there is no way to log out in the web UI (the API endpoint exists). See _common.mjs for usage.
import { run, setup, browser, open, finish, API, PW } from './_common.mjs';
import { createClient } from '../lib/client.mjs';
const PAGES = ['/', '/atencao', '/calendario', '/transacoes', '/importar', '/conciliacao', '/contas', '/cartoes', '/beneficios', '/investimentos', '/recorrencias', '/servicos', '/contratos', '/orcamento', '/relatorio', '/relatorio-anual', '/familia', '/perfil', '/regras', '/cambio', '/configuracoes/utilizadores', '/configuracoes/backup'];
run(async () => {
  const { email } = await setup();
  const c = createClient(API); await c.post('/auth/login', { email, password: PW });
  const api = [(await c.post('/auth/logout')).status, (await c.get('/auth/me')).status];
  const found = [];
  const b = await browser();
  for (const width of [1280, 390]) {
    await b.viewport(width, 800);
    for (const p of PAGES) { await open(b, p); found.push(...(await b.evaluate(`[...document.querySelectorAll('button,a,option,summary,[role=menuitem]')].map((e) => (e.getAttribute('aria-label') || e.textContent).trim()).filter((t) => /\\bsair\\b|terminar sess|logout|encerrar sess|fechar sess/i.test(t))`)).map((t) => `${p}@${width}: ${t}`)); }
  }
  await finish(b, found.length === 0, { pagesSearched: PAGES.length, widths: [1280, 390], logoutControls: found, apiLogoutThenMe: api });
});
