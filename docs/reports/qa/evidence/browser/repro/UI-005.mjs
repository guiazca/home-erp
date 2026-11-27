// UI-005: after the session ends (revoked on the server) the app never returns to the login screen and keeps showing cached data.
import { run, setup, browser, open, finish, API, PW } from './_common.mjs';
import { createClient } from '../lib/client.mjs';
run(async () => {
  const { must } = await setup();
  const invite = await must('POST', '/invites', { email: 'repro-membro@exemplo.local', role: 'MEMBER' });
  const guest = createClient(API);
  const reg = await guest.post('/auth/register', { email: 'repro-membro@exemplo.local', password: PW, displayName: 'Membro Sintético', inviteToken: invite.token });
  if (reg.status >= 300) throw new Error('registo ' + reg.text);
  const b = await browser('repro-membro@exemplo.local');
  await open(b, '/contas');
  await b.evaluate(`document.querySelector('nav a[href="/transacoes"]').click()`); await b.sleep(1500);
  const member = (await must('GET', '/members')).find((m) => m.email === 'repro-membro@exemplo.local');
  await must('POST', `/members/${member.membershipId}/revoke`, { reason: 'Reprodução sintética' });
  await b.sleep(32000); // beyond the 30 s staleTime
  await b.evaluate(`document.querySelector('nav a[href="/atencao"]').click()`); await b.sleep(2500);
  const inbox = await b.evaluate(`document.querySelector('main').innerText`);
  await b.evaluate(`document.querySelector('nav a[href="/contas"]').click()`); await b.sleep(2500);
  const state = await b.evaluate(`({ loginShown: Boolean(document.querySelector('#password')), accountStillVisible: document.body.innerText.includes('Conta Repro') })`);
  const statuses = b.net.slice(-8).map((n) => n.status);
  await finish(b, !state.loginShown && state.accountStillVisible, { ...state, inboxText: inbox.slice(0, 140), lastApiStatuses: statuses });
});
