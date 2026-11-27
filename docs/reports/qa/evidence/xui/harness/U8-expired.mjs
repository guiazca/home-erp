// U8, expiry variant: the session row is expired with SQL (setup only; DBNAME env), then the UI is observed.
import { execFileSync } from 'node:child_process';
import { main, evidence } from '../lib/harness.mjs';

await main(async (s, ui) => {
  await s.account('Conta Confidencial', { openingBalance: '4321.00' });
  await ui.login();
  await ui.nav('Contas', 1500); await ui.nav('Dashboard', 1500);
  execFileSync('docker', ['exec', 'home-erp-qa-xui-pg', 'psql', '-U', 'qa', '-d', process.env.DBNAME, '-qc', `update sessions set "expiresAt" = now() - interval '1 minute'`]);
  const out = { me: await ui.br.evaluate(`fetch('/api/v1/auth/me').then((r) => r.status)`) };
  await ui.sleep(35_000);
  await ui.nav('Contas', 6000);
  out.after = { path: await ui.path(), loginForm: await ui.run(`return !document.querySelector('#main-nav')`), cachedVisible: /Conta Confidencial/.test(await ui.text()), messages: await ui.messages() };
  evidence('U8-expiry.json', out);
  console.log(JSON.stringify(out));
  return !out.after.loginForm && out.after.cachedVisible;
}, { shots: '.' });
