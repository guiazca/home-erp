import { check, household, results } from './lib.mjs';
const h = await household('aud-cal');
const cal = async (a, b) => (await h.c.get(`/calendar?from=${a}&to=${b}`)).json;
const renda = (x) => x.events.filter((e) => e.title?.startsWith('Renda')).map((e) => [e.date, e.status, e.countsInTotal]);
console.log('\n== L. Calendário: séries, deriva, ocorrências movidas/canceladas, mudança de ano');
const ev = await h.c.post('/calendar/events', { title: 'Renda fim de mês', startDate: '2026-01-31', kind: 'OTHER', frequency: 'MONTHLY', amount: '500.00', currency: 'EUR', idempotencyKey: 'evt-renda-31-01' });
const id = ev.json?.id;
console.log('   evento: ' + ev.status);
const x1 = await cal('2026-01-01', '2026-06-30');
console.log('   série jan-jun: ' + JSON.stringify(renda(x1)));
check('cal', 'série mensal a partir de 31/01: 28/02, 31/03, 30/04 (sem deriva)', ['2026-02-28', '2026-03-31', '2026-04-30'], renda(x1).slice(1, 4).map((r) => r[0]));
const x2 = await cal('2026-11-01', '2027-02-28');
console.log('   série nov-fev: ' + JSON.stringify(renda(x2)));
check('cal', 'mudança de ano: 30/11, 31/12, 31/01, 28/02', ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28'], renda(x2).map((r) => r[0]));

const mv = await h.c.put(`/calendar/events/${id}/occurrences/2026-12-31`, { movedTo: '2027-01-02' });
console.log('   mover 31/12 -> 02/01/2027: HTTP ' + mv.status + ' ' + mv.text.slice(0, 140));
const x3 = await cal('2026-11-01', '2027-02-28');
console.log('   após mover: ' + JSON.stringify(renda(x3)));
check('cal', 'após mover 31/12 para 02/01: não há ocorrência em 31/12', false, renda(x3).some((r) => r[0] === '2026-12-31'));
check('cal', 'a ocorrência movida aparece em 02/01/2027', true, renda(x3).some((r) => r[0] === '2027-01-02'));

const canc = await h.c.put(`/calendar/events/${id}/occurrences/2027-01-31`, { status: 'CANCELLED' });
const pd = await h.c.put(`/calendar/events/${id}/occurrences/2027-02-28`, { status: 'PAID' });
const x4 = await cal('2026-11-01', '2027-02-28');
console.log('   após cancelar 31/01 e pagar 28/02: ' + JSON.stringify(renda(x4)) + ' totais ' + JSON.stringify(x4.totalsByCurrency));
const x4j = renda(x4).find((r) => r[0] === '2027-01-31');
check('cal', 'ocorrência cancelada 31/01 não conta no total', false, x4j?.[2] ?? false);

// Mover uma ocorrência para depois de uma ocorrência já existente (colisão)
const mvCol = await h.c.put(`/calendar/events/${id}/occurrences/2027-01-31`, { movedTo: '2027-02-28' });
console.log('   mover 31/01 para 28/02 (colide com ocorrência de fevereiro): HTTP ' + mvCol.status + ' ' + mvCol.text.slice(0, 120));
const x5 = await cal('2026-11-01', '2027-02-28');
console.log('   após colisão: ' + JSON.stringify(renda(x5)));

const del = await h.c.patch(`/calendar/events/${id}`, { isCancelled: true });
const x6 = await cal('2026-11-01', '2027-02-28');
console.log('   série cancelada: HTTP ' + del.status + ' eventos ' + renda(x6).length + ' totais ' + JSON.stringify(x6.totalsByCurrency));
const dash = (await h.c.get('/dashboard/summary')).json;
console.log('   dashboard upcoming (cancelada): ' + JSON.stringify(dash.upcoming.totalByCurrency));
console.log('\nFALHAS_PARTE9', results.filter((r) => !r.ok).length, 'de', results.length);
