// Pessoas, perfil, titularidade e convites contra a API real. Dados sintéticos.
// Exige uma base descartável acabada de criar: o primeiro registo é o
// administrador da instância.
//
//   node scripts/smoke-test-people.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done, skip } = createChecker('pessoas e convites');
const register = async (c, email, name, extra = {}) => c.post('/auth/register', { email, password: PASSWORD, displayName: name, ...extra });

const admin = createClient(BASE);
await register(admin, uniqueEmail('p-admin'), 'Admin Ficticio');
const instance = await admin.get('/instance');
check('GET /instance responde', 200, instance.status);
const isAdmin = instance.json?.isInstanceAdmin === true;

section('1. Pessoas sem login e perfil');
check(
  'sem sessão = 401',
  [401, 401, 401],
  await Promise.all(['/people', '/profile', '/invites'].map(async (p) => (await createClient(BASE).get(p)).status)),
);
const child = await admin.post('/people', { displayName: 'Filho Ficticio', relationship: 'filho' });
check('criar pessoa sem login = 201', 201, child.status);
check('campo desconhecido (userId) = 400', 400, (await admin.post('/people', { displayName: 'X', userId: 'abc' })).status);
const account = (
  await admin.post('/finance/accounts', {
    name: 'Poupança do filho',
    kind: 'ASSET',
    type: 'SAVINGS',
    currency: 'EUR',
    holderPersonId: child.json.id,
  })
).json.id;
check(
  'titular sem login numa conta',
  child.json.id,
  (await admin.get('/finance/accounts')).json.find((a) => a.id === account).holderPersonId,
);
const patched = await admin.patch('/profile', {
  displayName: 'Admin Novo',
  preferences: { language: 'pt-BR', startPage: '/calendario', timezone: 'Europe/Lisbon' },
});
check('perfil guardado', ['Admin Novo', 'pt-BR'], [patched.json.user.displayName, patched.json.preferences.language]);
check('/auth/me devolve preferências', '/calendario', (await admin.get('/auth/me')).json.preferences.startPage);
check(
  'página inicial desconhecida = 400',
  400,
  (await admin.patch('/profile', { preferences: { startPage: 'https://exemplo.local' } })).status,
);
check('fuso inválido = 400', 400, (await admin.patch('/profile', { preferences: { timezone: 'Lua/Base' } })).status);
check('não se altera o email pelo perfil', 400, (await admin.patch('/profile', { email: 'outro@exemplo.local' })).status);

if (!isAdmin) {
  skip('secções 2 e 3: os convites exigem o administrador da instância (a base não está vazia)');
  done();
}

section('2. Convites com o registo fechado');
await admin.patch('/instance/registration', { open: false });
const invite = await admin.post('/invites', { personId: child.json.id });
check('criar convite = 201', 201, invite.status);
check('o convite devolve um token', true, typeof invite.json?.token === 'string' && invite.json.token.length > 0);
check('a lista não devolve o token', false, (await admin.get('/invites')).text.includes(String(invite.json?.token)));
const anon = createClient(BASE);
check(
  'pré-visualização pública',
  'Filho Ficticio',
  (await anon.post('/auth/invites/preview', { token: invite.json.token })).json.personName,
);
const address = uniqueEmail('p-filho');
check('sem convite o registo está fechado = 403', 403, (await register(createClient(BASE), address, 'X')).status);
const member = createClient(BASE);
check('registo com convite = 201', 201, (await register(member, address, 'Filho com acesso', { inviteToken: invite.json.token })).status);
check('é a mesma pessoa, com o histórico', child.json.id, (await member.get('/profile')).json.person.id);
check(
  'vê os dados da casa (visibilidade familiar)',
  true,
  (await member.get('/finance/accounts')).json.some((a) => a.id === account),
);
check(
  'o convite não serve duas vezes = 404',
  404,
  (await register(createClient(BASE), uniqueEmail('p-2'), 'Y', { inviteToken: invite.json.token })).status,
);
check('membro não cria convites = 403', 403, (await member.post('/invites', {})).status);
check('membro não lista convites = 403', 403, (await member.get('/invites')).status);
check('membro não abre o registo = 403', 403, (await member.patch('/instance/registration', { open: true })).status);
check('membro não vê backups = 403', 403, (await member.get('/backup/backups')).status);
// Esta recusa vem do serviço (PERSON_NAME_CHANGE_ON_PROFILE), não de validação: afirma-se o código (L12-15).
const renamed = await member.patch(`/people/${(await admin.get('/profile')).json.person.id}`, { displayName: 'Z' });
check('membro não muda o nome de quem tem acesso = 400', 400, renamed.status);
check('… pelo motivo certo', 'PERSON_NAME_CHANGE_ON_PROFILE', renamed.json?.messageCode);
check('preferências são individuais', null, (await member.get('/auth/me')).json.preferences.startPage);
const revocable = await admin.post('/invites', {});
check('anular = 200', 200, (await admin.post(`/invites/${revocable.json.id}/revoke`)).status);
check('convite anulado = 404', 404, (await createClient(BASE).post('/auth/invites/preview', { token: revocable.json.token })).status);

section('3. Isolamento entre households');
await admin.patch('/instance/registration', { open: true });
const other = createClient(BASE);
await register(other, uniqueEmail('p-outro'), 'Outra Casa');
check(
  'outra casa não vê pessoas',
  false,
  (await other.get('/people')).json.some((p) => p.id === child.json.id),
);
const foreign = [
  await other.patch(`/people/${child.json.id}`, { relationship: 'x' }),
  await other.post('/finance/accounts', { name: 'x', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: child.json.id }),
];
check('acessos alheios = 404', [404], [...new Set(foreign.map((r) => r.status))]);

done();
