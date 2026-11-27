// U1: the web app has no way to log out. Fresh empty database. arg: API base URL.
import { readdirSync, readFileSync } from 'node:fs';
import { main, evidence, EMAIL, PASSWORD } from '../lib/harness.mjs';

const ROUTES = ['/', '/atencao', '/calendario', '/transacoes', '/importar', '/conciliacao', '/contas', '/cartoes', '/beneficios',
  '/investimentos', '/recorrencias', '/servicos', '/contratos', '/orcamento', '/relatorio', '/relatorio-anual', '/familia',
  '/perfil', '/regras', '/cambio', '/configuracoes/backup', '/configuracoes/utilizadores'];
const LOGOUT = /logout|log out|sign ?out|terminar( a)? sess|encerrar( a)? sess|fechar( a)? sess|\bsair\b|desligar-se|mudar de utilizador/i;

await main(async (s, ui) => {
  await s.account('Conta Ordem');
  await ui.login();
  const found = [];
  const pages = {};
  const collect = (where) => ui.run(`
    all('details').forEach((d) => d.open = true);
    return all('a,button,[role=button],[role=menuitem],input[type=submit],summary,select option').map((e) => nameOf(e) + (e.getAttribute('title') ? ' [' + e.getAttribute('title') + ']' : '') + (e.getAttribute('href') ? ' -> ' + e.getAttribute('href') : ''))`)
    .then((names) => { pages[where] = { controls: names.length, matches: names.filter((n) => LOGOUT.test(n)) }; found.push(...pages[where].matches.map((m) => `${where}: ${m}`)); return names; });
  for (const route of ROUTES) {
    await ui.go(route);
    await collect(route);
    const body = await ui.run(`return document.body.innerText`);
    pages[route].textMatches = body.split('\n').filter((l) => LOGOUT.test(l));
    if (route === '/perfil') { pages[route].allControls = await ui.run(`return all('a,button').map(nameOf)`); await ui.shot('u1-perfil.png'); }
  }
  // Narrow screens, menu open.
  for (const width of [768, 375, 320]) {
    await ui.br.viewport(width, 800, true);
    await ui.go('/');
    const toggle = await ui.run(`const t = document.querySelector('.nav-toggle'); const visible = !!t && getComputedStyle(t).display !== 'none'; if (visible) t.click(); return visible`);
    await ui.sleep(300);
    await collect(`narrow-${width}`);
    pages[`narrow-${width}`].menuButtonVisible = toggle;
    if (width === 375) await ui.shot('u1-narrow-375-menu.png');
  }
  const assets = '<repo>/apps/web/dist/assets';
  const bundle = readdirSync(assets).filter((f) => f.endsWith('.js')).map((f) => readFileSync(`${assets}/${f}`, 'utf8')).join('');
  const bundleHasLogout = /auth\/logout/.test(bundle);

  // Control: the API does offer logout (same session cookie, from the page itself).
  const control = await ui.br.evaluate(`(async () => { const before = (await fetch('/api/v1/auth/me')).status; const out = (await fetch('/api/v1/auth/logout', { method: 'POST' })).status; const after = (await fetch('/api/v1/auth/me')).status; return { before, out, after } })()`);
  const result = { routes: ROUTES.length, matches: found, bundleCallsLogout: bundleHasLogout, apiControl: control, pages };
  evidence('U1.json', result);
  console.log(JSON.stringify({ matches: found, textMatches: Object.entries(pages).filter(([, p]) => p.textMatches?.length).map(([k, p]) => [k, p.textMatches]), bundleHasLogout, control, profileControls: pages['/perfil'].allControls }));
  return found.length === 0 && !bundleHasLogout;
}, { shots: '.' });
