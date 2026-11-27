// UI-004: when data requests fail (HTTP 500), screens show "there is no data" instead of an error.
import { run, setup, browser, open, finish, WEB } from './_common.mjs';
const CLAIMS = { '/atencao': 'Nada precisa da sua atenção', '/transacoes': 'Sem transações', '/contas': 'Ainda não há contas', '/cartoes': 'Ainda não há cartões', '/investimentos': 'Ainda não há carteiras', '/recorrencias': 'Ainda não há recorrências', '/servicos': 'Ainda não há fornecedores', '/orcamento': 'Sem limites nem despesas', '/regras': 'Ainda não há regras', '/cambio': 'Ainda não há taxas' };
run(async () => {
  await setup();
  const b = await browser();
  b.on('Fetch.requestPaused', (p) => { if (/\/(auth\/me|maintenance|instance)$/.test(p.request.url)) void b.send('Fetch.continueRequest', { requestId: p.requestId }); else void b.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 500, responseHeaders: [{ name: 'Content-Type', value: 'application/problem+json' }], body: Buffer.from('{"title":"Erro","status":500,"detail":"Erro interno sintético"}').toString('base64') }); });
  await b.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/v1/*' }] });
  const result = {};
  for (const [p, claim] of Object.entries(CLAIMS)) {
    await b.goto(WEB + p); await b.sleep(5500);
    result[p] = await b.evaluate(`({ claimsNoData: (document.querySelector('main')?.innerText ?? '').includes(${JSON.stringify(claim)}), errorShown: [...document.querySelectorAll('[role=alert]')].length > 0 })`);
  }
  await b.goto(WEB + '/'); await b.sleep(9000);
  const dashboard = await b.evaluate(`document.querySelector('main').innerText`);
  const bad = Object.values(result).filter((r) => r.claimsNoData && !r.errorShown).length;
  await finish(b, bad > 0 || dashboard.trim() === 'A carregar…', { falseEmptyScreens: bad, result, dashboardAfter9s: dashboard.slice(0, 80) });
});
