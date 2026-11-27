// U8: after the session is revoked the app never goes to the login screen and cached data stays visible.
// Revocation is a real action: another device changes the password ("other sessions ended"). Fresh database.
// Takes about 100 s (waits beyond the 30 s staleTime and the 30 s maintenance poll). arg: API base URL.
import { createClient } from '<repo>/scripts/lib/client.mjs';
import { main, evidence, today, EMAIL, PASSWORD } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const acc = await s.account('Conta Confidencial', { openingBalance: '4321.00' });
  await s.post('/transactions/expense', { accountId: acc.id, categoryId: s.leaf('EXPENSE').id, amount: '77.00', currency: 'EUR', date: today(), description: 'Consulta sintetica privada' });
  await ui.login();
  const out = {};
  const view = async () => {
    const text = await ui.text();
    return { path: await ui.path(), loginForm: await ui.run(`return !!field('Palavra-passe') && !document.querySelector('#main-nav')`), cachedSecret: /Consulta sintetica privada|Conta Confidencial|4\s?321|4\s?244/.test(text), messages: await ui.messages(), text: text.slice(0, 260) };
  };
  await ui.nav('Contas', 1500); await ui.nav('Transações', 1500); await ui.nav('Dashboard', 1500);

  const other = createClient(s.origin);
  await other.post('/auth/login', { email: EMAIL, password: PASSWORD });
  const changed = await other.post('/auth/password', { currentPassword: PASSWORD, newPassword: `${PASSWORD}-nova` });
  out.revocation = { status: changed.status, otherSessionsEnded: changed.json?.otherSessionsEnded, browserSessionNow: await ui.br.evaluate(`fetch('/api/v1/auth/me').then((r) => r.status)`) };

  const since = ui.proxy.log.length;
  await ui.nav('Transações', 1500);
  out.immediately = await view();
  await ui.sleep(65_000);          // idle: does anything notice by itself?
  out.idle65s = await view();
  await ui.nav('Contas', 6000);
  out.staleRevisit = await view();
  await ui.shot('u8-contas-apos-revogacao.png');
  await ui.nav('Transações', 6000);
  out.staleTransactions = await view();
  await ui.nav('Orçamento', 6000);  // never visited: nothing cached
  out.neverVisited = await view();
  await ui.shot('u8-orcamento.png');
  await ui.nav('Precisa de atenção', 6000);
  out.neverVisitedInbox = await view();
  // Try to write.
  await ui.nav('Transações', 1500);
  await ui.click('Despesa', { scope: '.page-header' });
  await ui.type('Valor', '1,00'); await ui.type('Descrição', 'Depois de revogada'); await ui.choose('Categoria', ' / ', 'main form'); await ui.choose('Pago com', 'Conta Confidencial');
  await ui.click('Guardar', { scope: 'main form', wait: 2500 });
  out.write = await view();
  await ui.shot('u8-escrita.png');
  const seen = ui.proxy.log.slice(since);
  out.requestsAfterRevocation = Object.fromEntries(Object.entries(seen.reduce((m, e) => { const k = `${e.method} ${e.url.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id')} ${e.upstream}`; m[k] = (m[k] ?? 0) + 1; return m; }, {})));
  // Control: a reload does show the login screen.
  await ui.br.goto(`${ui.proxy.url}/transacoes`); await ui.sleep(1500);
  out.afterReload = await view();
  evidence('U8.json', out);
  console.log(JSON.stringify(out, null, 1));
  return !out.idle65s.loginForm && !out.write.loginForm && out.staleRevisit.cachedSecret;
}, { shots: '.', timeoutMs: 200_000 });
