import { check, cents, fmt, household, accBal, oracleStatements, results } from './lib.mjs';
const h = await household('aud-consist');
const bank = (await h.c.post('/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' })).json.id;
const card = (await h.c.post('/cards', { name: 'Cartão cons', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: bank })).json.id;
let k = 0; const key = () => `aud-cons-${Date.now()}-${++k}`;
await h.c.post('/transactions/expense', { cardId: card, categoryId: h.expense, amount: '80.00', currency: 'EUR', date: '2026-12-10', description: 'Compra dez' });
await h.c.post('/transactions/expense', { cardId: card, categoryId: h.expense, amount: '20.00', currency: 'EUR', date: '2026-12-30', description: 'Compra fim dez' });
const rule = (await h.c.post('/recurring', { name: 'Assinatura', categoryId: h.expense, accountId: bank, expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 31, startDate: '2026-12-31' })).json.id;
await h.c.post(`/recurring/${rule}/generate`, {});
const calRange = async (from, to) => (await h.c.get(`/calendar?from=${from}&to=${to}`)).json;
const dash = async () => (await h.c.get('/dashboard/summary')).json;
const ruleCharges = async () => (await h.c.get('/recurring')).json.find((r) => r.id === rule).nextCharges;
const cardDueIn30 = () => 80; // oráculo: fatura de 25/12 (80) vence 08/01, dentro de 30 dias a contar de 13/12

console.log('\n== I. Consistência calendário / dashboard / cartões / recorrências');
const charges = await ruleCharges();
check('cons', 'recorrência fim de mês: 31/12, 31/01, 28/02 (clamp)', ['2026-12-31', '2027-01-31', '2027-02-28'], charges.slice(0, 3).map((c) => c.dueDate));

// Oráculo cartão
const cs = oracleStatements([{ date: '2026-12-10', cents: 8000 }, { date: '2026-12-30', cents: 2000 }], 25, 8);
check('cons', 'oráculo cartão: fatura 25/12 = 80 (vence 08/01), fatura 25/01 = 20 (vence 08/02)', [['2026-12-25', '8000', '2027-01-08'], ['2027-01-25', '2000', '2027-02-08']], cs.map((x) => [x.closing, String(x.total), x.due]));

let cal = await calRange('2026-12-13', '2027-02-28');
const calTotal = cents(cal.totalsByCurrency[0].toPay);
const expTotal = 8000 + 2000 + 3000 * 3;
check('cons', 'calendário 13/12–28/02: total a pagar = 80 + 20 + 3x30', expTotal, calTotal);
const dash30 = await dash();
const upc = dash30.upcoming;
const expUpc = 8000 + 3000; // 30 dias: cartão 08/01 (80) + recorrência 31/12 (30)
check('cons', 'dashboard próximos 30 dias = 80 (cartão 08/01) + 30 (recorrência 31/12)', expUpc, cents(upc.totalByCurrency.EUR));
const cal30 = await calRange('2026-12-13', '2027-01-12');
const cal30Total = cents(cal30.totalsByCurrency[0].toPay);
check('cons', 'calendário na mesma janela de 30 dias bate com o dashboard', cents(upc.totalByCurrency.EUR), cal30Total);
console.log('   (observado: dashboard upcoming -> ' + JSON.stringify(upc.items.map((i) => [i.kind, i.label, i.dueDate, i.amount, i.includedInStatement])) + ')');

console.log('   -- pausar a recorrência');
const pause = await h.c.patch(`/recurring/${rule}`, { isActive: false });
check('cons', 'pausar recorrência = 200', 200, pause.status);
cal = await calRange('2026-12-13', '2027-02-28');
console.log('   (observado: calendário com regra pausada -> total ' + cal.totalsByCurrency[0]?.toPay + ' eventos RECURRING=' + cal.events.filter((e) => e.source === 'RECURRING').length + ')');
const dashPaused = (await dash()).upcoming;
console.log('   (observado: dashboard com regra pausada -> total ' + JSON.stringify(dashPaused.totalByCurrency) + ')');
check('cons', 'pausada: calendário e dashboard concordam sobre a regra (ambos sem as recorrências, ou ambos com)', cents(dashPaused.totalByCurrency.EUR ?? 0), cents(((await calRange('2026-12-13', '2027-01-12')).totalsByCurrency[0] ?? { toPay: '0' }).toPay) - 0 === cents(dashPaused.totalByCurrency.EUR ?? 0) ? cents(dashPaused.totalByCurrency.EUR ?? 0) : -1);
const gen = await h.c.post(`/recurring/${rule}/generate`, {});
check('cons', 'gerar com regra pausada não cria cobranças', 0, gen.json?.created ?? 0);
await h.c.patch(`/recurring/${rule}`, { isActive: true });
await h.c.post(`/recurring/${rule}/generate`, {});
cal = await calRange('2026-12-13', '2027-02-28');
check('cons', 'retomar: total volta a 80+20+90 (sem duplicados por período)', expTotal, cents(cal.totalsByCurrency[0].toPay));

console.log('   -- alterar o dia de 31 para 15');
await h.c.patch(`/recurring/${rule}`, { dayOfMonth: 15 });
await h.c.post(`/recurring/${rule}/generate`, {});
const ch2 = (await ruleCharges()).map((c) => c.dueDate);
const perMonth = ch2.reduce((m, d) => ((m[d.slice(0, 7)] = (m[d.slice(0, 7)] ?? 0) + 1), m), {});
check('cons', 'alterar dia: nenhum mês com duas cobranças', true, Object.values(perMonth).every((n) => n === 1));
console.log('   (observado: datas após alterar dia para 15 -> ' + ch2.slice(0, 5).join(', ') + ')');

console.log('   -- dispensar e conciliar cobrança');
const ch = (await ruleCharges());
const dismissTarget = ch[1].id; // 31/01
const dis = await h.c.post(`/recurring/charges/${dismissTarget}/dismiss`, { reason: 'Cancelada pelo titular' });
console.log('   (observado: dispensar cobrança -> HTTP ' + dis.status + ' ' + dis.text.slice(0, 140) + ')');
cal = await calRange('2026-12-13', '2027-02-28');
console.log('   (observado: total após dispensar -> ' + cal.totalsByCurrency[0]?.toPay + ')');
const dsm = (await h.c.get(`/recurring/${rule}/dismissed-charges`)).json;
console.log('   (observado: descartadas -> ' + JSON.stringify(dsm).slice(0, 200) + ')');

const pay31 = await h.c.post('/transactions/expense', { accountId: bank, categoryId: h.expense, amount: '30.00', currency: 'EUR', date: '2026-12-31', description: 'Assinatura dez' });
const match = await h.c.post(`/recurring/charges/${(await ruleCharges())[0].id}/match`, { transactionId: pay31.json.id });
console.log('   (observado: conciliar cobrança 31/12 com despesa de 30 -> HTTP ' + match.status + ' ' + match.text.slice(0, 160) + ')');
cal = await calRange('2026-12-13', '2027-02-28');
console.log('   (observado: calendário após conciliar -> total ' + cal.totalsByCurrency[0]?.toPay + ' eventos=' + JSON.stringify(cal.events.filter(e=>e.source==='RECURRING').map(e=>[e.date,e.status])) + ')');
console.log('\nFALHAS_PARTE6', results.filter((r) => !r.ok).length, 'de', results.length);
