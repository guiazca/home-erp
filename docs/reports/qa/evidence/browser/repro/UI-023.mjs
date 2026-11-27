// UI-023: an invitation link opened in a signed-in browser, or pasted into an already open login tab, is ignored silently.
import { run, setup, browser, finish, WEB } from './_common.mjs';
import { openBrowser } from '../lib/drv.mjs';
run(async () => {
  const { must } = await setup();
  const invite = await must('POST', '/invites', { email: 'repro-convidado@exemplo.local', role: 'MEMBER' });
  const b = await browser(); await b.goto('about:blank'); await b.goto(WEB + '/#convite=' + invite.token); await b.sleep(1500);
  const signedIn = await b.evaluate(`({ dashboard: Boolean(document.querySelector('.sidebar')), mentionsInvite: /convite/i.test(document.querySelector('main')?.innerText ?? '') })`);
  await b.close();
  const c = await openBrowser(); await c.goto(WEB + '/'); await c.sleep(1500); await c.evaluate(`location.hash = 'convite=${invite.token}'`); await c.sleep(1200);
  const openTab = await c.evaluate(`document.querySelector('.auth__box p').textContent`);
  await finish(c, (signedIn.dashboard && !signedIn.mentionsInvite) || openTab === 'Entrar na sua casa', { signedIn, openLoginTabSubtitle: openTab });
});
