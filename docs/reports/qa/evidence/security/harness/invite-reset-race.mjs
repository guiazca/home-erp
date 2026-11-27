import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:3351';
const must = (r, l) => { if (r.status >= 300) throw new Error(`${l}: ${r.status} ${r.text}`); return r.json; };
const admin = createClient(base);
await admin.post('/auth/register', { email: `race-admin-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'RaceAdmin' });

console.log('--- invite claim race: 15 concurrent registrations with the SAME single-use token ---');
{
  const inv = must(await admin.post('/invites', {}), 'invite');
  const res = await Promise.all(
    Array.from({ length: 15 }, (_, i) =>
      createClient(base).post('/auth/register', { email: `racer-${i}-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: `Racer${i}`, inviteToken: inv.token }),
    ),
  );
  const ok = res.filter((r) => r.status < 300).length;
  console.log(JSON.stringify({ sent: 15, succeeded: ok, expect: 1 }));
  const members = must(await admin.get('/members'), 'members');
  console.log('members created from this invite round (by displayName Racer*):', members.filter((m) => m.displayName.startsWith('Racer')).length, 'expect 1');
}

console.log('--- password-reset race: 15 concurrent uses of the SAME recovery token ---');
{
  const inv2 = must(await admin.post('/invites', {}), 'invite2');
  const victim = createClient(base);
  await victim.post('/auth/register', { email: `race-victim-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'RaceVictim', inviteToken: inv2.token });
  const members = must(await admin.get('/members'), 'members');
  const target = members.find((m) => m.displayName === 'RaceVictim');
  const issued = must(await admin.post(`/members/${target.membershipId}/password-reset`, {}), 'issue');
  const res = await Promise.all(
    Array.from({ length: 15 }, (_, i) => createClient(base).post('/auth/password-reset', { token: issued.token, newPassword: `new-pass-${i}-0123456789` })),
  );
  const ok = res.filter((r) => r.status < 300).length;
  console.log(JSON.stringify({ sent: 15, succeeded: ok, expect: 1 }));
}
