// UI-011 (WCAG 2.4.2): every screen has the same document title.
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  await setup();
  const b = await browser(); const titles = {};
  for (const p of ['/', '/transacoes', '/contas', '/cartoes', '/calendario', '/orcamento', '/relatorio', '/perfil']) { await open(b, p); titles[p] = await b.evaluate('document.title'); }
  await finish(b, new Set(Object.values(titles)).size === 1, { titles });
});
