// Calendário financeiro contra a API real, com dois households. Dados sintéticos.
//
//   node scripts/smoke-test-calendar.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done } = createChecker('calendário');
async function household(label) {
  const c = createClient(BASE);
  await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  return c;
}
const A = await household('cal-a');
const B = await household('cal-b');
const iso = (d) => d.toISOString().slice(0, 10);
const inDays = (n) => iso(new Date(Date.now() + n * 86_400_000));
const from = inDays(-5);
const to = inDays(120);
const view = async (c, extra = '') => (await c.get(`/finance/calendar?from=${from}&to=${to}${extra}`)).json;

section('1. Autorização e validação');
check('sem sessão = 401', 401, (await createClient(BASE).get(`/finance/calendar?from=${from}&to=${to}`)).status);
check('sem intervalo = 400', 400, (await A.get('/finance/calendar')).status);
check('data impossível = 400', 400, (await A.get('/finance/calendar?from=2026-02-30&to=2026-03-31')).status);
check('intervalo demasiado grande = 400', 400, (await A.get('/finance/calendar?from=2026-01-01&to=2028-01-01')).status);
check('origem desconhecida = 400', 400, (await A.get(`/finance/calendar?from=${from}&to=${to}&source=BANK`)).status);
check('valor sem moeda = 400', 400, (await A.post('/finance/calendar/events', { title: 'x', startDate: inDays(3), amount: '5' })).status);
check(
  'valor como number = 400',
  400,
  (await A.post('/finance/calendar/events', { title: 'x', startDate: inDays(3), amount: 5, currency: 'EUR' })).status,
);

section('2. Evento manual e origem derivada');
const key = `smoke-cal-${Date.now()}`;
const body = { title: 'IRS ficticio', kind: 'TAX', startDate: inDays(30), amount: '250.00', currency: 'EUR', idempotencyKey: key };
const first = await A.post('/finance/calendar/events', body);
check('criar = 201', 201, first.status);
check('repetir devolve o mesmo evento', first.json.id, (await A.post('/finance/calendar/events', body)).json.id);
const card = (
  await A.post('/finance/benefit-cards', {
    name: 'Refeicao',
    currency: 'EUR',
    expectedTopUpAmount: '150',
    expectedTopUpDay: new Date(Date.now() + 40 * 86_400_000).getUTCDate(),
  })
).json.id;
await A.post('/finance/recurring', {
  name: 'Ginasio',
  currency: 'BRL',
  frequency: 'MONTHLY',
  startDate: inDays(10),
  expectedAmount: '90.00',
});
let events = (await view(A)).events;
check('três origens presentes', ['BENEFIT_TOPUP', 'MANUAL', 'RECURRING'], [...new Set(events.map((e) => e.source))].sort());
check('sem identificadores repetidos', events.length, new Set(events.map((e) => e.id)).size);
check(
  'ler duas vezes devolve o mesmo',
  events.map((e) => e.id),
  (await view(A)).events.map((e) => e.id),
);
check(
  'totais separados por moeda',
  ['BRL', 'EUR'],
  (await view(A)).totalsByCurrency.map((t) => t.currency),
);
check('o carregamento previsto não é uma saída', '250.000000', (await view(A)).totalsByCurrency.find((t) => t.currency === 'EUR').toPay);

section('3. Ocorrências');
const occurrence = `/finance/calendar/events/${first.json.id}/occurrences/${body.startDate}`;
check('concluir = 200', 200, (await A.put(occurrence, { status: 'PAID' })).status);
check('repetir é idempotente', 200, (await A.put(occurrence, { status: 'PAID' })).status);
check('estado pago', 'PAID', (await view(A, '&source=MANUAL')).events[0].status);
check('não criou transações', 0, (await A.get('/finance/transactions')).json.items.length);
check(
  'data sem ocorrência = 404',
  404,
  (await A.put(`/finance/calendar/events/${first.json.id}/occurrences/${inDays(31)}`, { status: 'PAID' })).status,
);
check(
  'data inválida no caminho = 400',
  400,
  (await A.put(`/finance/calendar/events/${first.json.id}/occurrences/amanha`, { status: 'PAID' })).status,
);

section('4. Isolamento');
// Sem evento criado a secção testaria /events/undefined e o 404 passaria por construção (L12-18).
if (!first.json?.id) throw new Error('evento de preparação não criado: a secção de isolamento não teria alvo');
const foreign = [
  await B.get(`/finance/calendar/events/${first.json.id}`),
  await B.patch(`/finance/calendar/events/${first.json.id}`, { title: 'x' }),
  await B.put(occurrence, { status: null }),
];
check('acessos alheios = 404', [404], [...new Set(foreign.map((r) => r.status))]);
check('B não vê eventos de A', 0, (await view(B)).events.length);
check(
  'o cartão de A continua lá',
  true,
  (await view(A)).events.some((e) => e.id.startsWith(`topup:${card}`)),
);

done();
