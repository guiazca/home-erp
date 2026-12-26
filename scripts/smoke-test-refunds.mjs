// Ligações de reembolso (ADR-0019) contra a API real, com dois households.
// Dados exclusivamente sintéticos.
//
//   node scripts/smoke-test-refunds.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done } = createChecker('reembolsos');

async function household(label) {
  const c = createClient(BASE);
  await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  const flat = (await c.get('/finance/categories/flat')).json;
  const category = (type) => flat.find((x) => x.type === type && x.parentId).id;
  const account = (
    await c.post('/finance/accounts', {
      name: 'Banco Ficticio',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
    })
  ).json.id;
  const spend = async (amount, date = '2026-11-02', description = 'Compra ficticia') =>
    (
      await c.post('/finance/transactions/expense', {
        accountId: account,
        categoryId: category('EXPENSE'),
        amount,
        currency: 'EUR',
        date,
        description,
      })
    ).json.id;
  const receive = async (amount, date = '2026-11-10') =>
    (
      await c.post('/finance/transactions/income', {
        accountId: account,
        categoryId: category('INCOME'),
        amount,
        currency: 'EUR',
        date,
        description: 'Entrada ficticia',
      })
    ).json.id;
  const link = (creditTransactionId, ...pairs) =>
    c.post('/finance/refunds/links', {
      creditTransactionId,
      allocations: pairs.map(([expenseTransactionId, amount]) => ({ expenseTransactionId, amount })),
    });
  const month = async (m = '2026-11-15') => (await c.get(`/finance/reports/monthly?month=${m}`)).json;
  const balance = async () => (await c.get('/finance/accounts')).json.find((a) => a.id === account).balance;
  return { c, account, spend, receive, link, month, balance };
}

const A = await household('reemb-a');
const B = await household('reemb-b');
const purchase = await A.spend('100.00', '2026-10-05');
const second = await A.spend('50.00');
const back = await A.receive('130.00');
const balanceBefore = await A.balance();
const ledgerBefore = (await A.c.get('/finance/transactions?limit=50')).json.items.map((t) => [t.id, t.kind, t.status, t.amount]);

section('1. Entrada inválida');
check(
  'sem sessão = 401',
  [401, 401, 401],
  await Promise.all(
    [
      createClient(BASE).post('/finance/refunds/links', {}),
      createClient(BASE).get(`/finance/refunds/candidates?creditId=${back}`),
      createClient(BASE).get(`/finance/transactions/${back}/refunds`),
    ].map(async (r) => (await r).status),
  ),
);
const body = (allocations, extra = {}) => ({ creditTransactionId: back, allocations, ...extra });
for (const [label, payload] of [
  ['montante como number', body([{ expenseTransactionId: second, amount: 10 }])],
  ['montante negativo', body([{ expenseTransactionId: second, amount: '-10' }])],
  ['montante zero', body([{ expenseTransactionId: second, amount: '0.00' }])],
  ['montante com vírgula', body([{ expenseTransactionId: second, amount: '1,5' }])],
  ['montante que não cabe na coluna', body([{ expenseTransactionId: second, amount: '9'.repeat(20) }])],
  ['sem despesas', body([])],
  ['allocations em falta', { creditTransactionId: back }],
  ['id inválido', body([{ expenseTransactionId: 'abc', amount: '1' }])],
  ['note null', body([{ expenseTransactionId: second, amount: '1' }], { note: null })],
  ['campo desconhecido', body([{ expenseTransactionId: second, amount: '1' }], { householdId: second })],
])
  check(`${label} = 400`, 400, (await A.c.post('/finance/refunds/links', payload)).status);
check('pesquisa de candidatas sem creditId = 400', 400, (await A.c.get('/finance/refunds/candidates')).status);

section('2. Sugestões, sem ligar nada');
const suggested = await A.c.get(`/finance/refunds/candidates?creditId=${back}`);
check('sugestões = 200', 200, suggested.status);
check(
  'inclui as duas despesas',
  true,
  [purchase, second].every((id) => suggested.json.items.some((i) => i.transactionId === id)),
);
check('nada ligado', 0, (await A.c.get(`/finance/transactions/${back}/refunds`)).json.links.length);

section('3. Isolamento entre households');
const foreign = await B.receive('10.00');
const own = await B.spend('10.00');
check('ligar o crédito de A = 404', 404, (await B.link(back, [own, '1.00'])).status);
check('ligar a despesa de A a um crédito de B = 404', 404, (await B.link(foreign, [purchase, '1.00'])).status);
check('detalhe de A = 404', 404, (await B.c.get(`/finance/transactions/${purchase}/refunds`)).status);
check('candidatas do crédito de A = 404', 404, (await B.c.get(`/finance/refunds/candidates?creditId=${back}`)).status);
check(
  'candidatas de B não incluem A',
  [own],
  (await B.c.get(`/finance/refunds/candidates?creditId=${foreign}`)).json.items.map((i) => i.transactionId),
);

section('4. Repartir um reembolso');
const linked = await A.link(back, [purchase, '80.00'], [second, '20.00']);
check('ligação = 201', 201, linked.status);
check('excedente por identificar', '30.000000', linked.json.credit.unidentified);
check(
  'desligar a ligação de A como B = 404',
  404,
  (await B.c.post(`/finance/refunds/links/${linked.json.linkIds[0]}/unlink`, { reason: 'x' })).status,
);
const november = await A.month();
check('receita só com o excedente', '30.000000', november.income);
check(
  'bruto, reembolsos, líquido',
  ['50.000000', '100.000000', '-50.000000'],
  [november.grossExpenses, november.refunds, november.expenses],
);
check(
  'outubro não muda',
  ['100.000000', '0.000000', '100.000000'],
  await A.month('2026-10-15').then((r) => [r.grossExpenses, r.refunds, r.expenses]),
);
const dash = (await A.c.get('/finance/dashboard/summary?month=2026-11-15')).json.month;
check(
  'dashboard igual ao relatório',
  [november.income, november.grossExpenses, november.refunds, november.expenses],
  [dash.income, dash.grossExpense, dash.refunds, dash.expense],
);
const budget = (await A.c.get('/finance/budgets/status?month=2026-11-15')).json.byCurrency[0].totals;
check(
  'orçamento: bruto, reembolsado, líquido',
  ['50.000000', '100.000000', '-50.000000'],
  [budget.totalGross, budget.totalRefunded, budget.totalSpent],
);
const csv = (await A.c.get('/finance/reports/export/annual?year=2026')).text;
check(
  'CSV anual com bruto e reembolsos',
  true,
  csv.startsWith('section,period,currency,income,expenses,net,cumulative_net,gross_expenses,refunds'),
);
check('saldo bancário igual', balanceBefore, await A.balance());
check(
  'movimentos originais iguais',
  ledgerBefore,
  (await A.c.get('/finance/transactions?limit=50')).json.items.map((t) => [t.id, t.kind, t.status, t.amount]),
);
check(
  'lista mostra o reembolsado',
  '80.000000',
  (await A.c.get('/finance/transactions?limit=50')).json.items.find((t) => t.id === purchase).refundLinked,
);

section('5. Limites e proteções');
check('acima do que sobra no crédito = 400', 400, (await A.link(back, [await A.spend('99.00'), '30.01'])).status);
check('acima do elegível = 400', 400, (await A.link(await A.receive('500.00', '2026-11-11'), [purchase, '20.01'])).status);
check('mesmo par outra vez = 409', 409, (await A.link(back, [purchase, '1.00'])).status);
check('anular a despesa reembolsada = 400', 400, (await A.c.del(`/finance/transactions/${purchase}`, { reason: 'engano' })).status);

section('6. Concorrência através da API');
const target = await A.spend('300.00', '2026-11-03');
const money = await A.receive('300.00', '2026-11-12');
const burst = (await Promise.all(Array.from({ length: 8 }, () => A.link(money, [target, '100.00'])))).map((r) => r.status);
check('o mesmo pedido 8 vezes: um 201', 1, burst.filter((s) => s === 201).length);
check(
  'os restantes são recusas, nunca 5xx',
  true,
  burst.every((s) => [201, 400, 409].includes(s)),
);
check('ficou uma única ligação', '200.000000', (await A.c.get(`/finance/transactions/${money}/refunds`)).json.unidentified);

section('7. Desfazer');
const id = linked.json.linkIds[0];
check('sem motivo = 400', 400, (await A.c.post(`/finance/refunds/links/${id}/unlink`, {})).status);
check('motivo só com espaços = 400', 400, (await A.c.post(`/finance/refunds/links/${id}/unlink`, { reason: '   ' })).status);
check('desfazer = 201', 201, (await A.c.post(`/finance/refunds/links/${id}/unlink`, { reason: 'ligado à compra errada' })).status);
check('segunda vez = 400', 400, (await A.c.post(`/finance/refunds/links/${id}/unlink`, { reason: 'outra' })).status);
const history = (await A.c.get(`/finance/transactions/${purchase}/refunds`)).json;
check('histórico preservado', [false, 'ligado à compra errada'], [history.links[0].active, history.links[0].unlinkReason]);
check('despesa volta ao bruto', ['100.000000', '0.000000', '100.000000'], [history.gross, history.refunded, history.net]);

section('8. Alertas de contratos acompanham os reembolsos');
const alerts = async () => {
  const res = await A.c.get('/finance/inbox');
  if (res.status !== 200) throw new Error(`/finance/inbox respondeu ${res.status}`);
  return res.json;
};
const openCount = async () => {
  const body = await alerts();
  const items = Array.isArray(body) ? body : (body.items ?? []);
  return items.filter((i) => i.kind === 'DISCREPANCY').length;
};
const provider = (await A.c.post('/finance/providers', { name: 'Telecom Reembolso Ficticia' })).json.id;
const contract = (
  await A.c.post('/finance/contracts', {
    providerId: provider,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
  })
).json.id;
const invoice = (
  await A.c.post('/finance/bills', {
    providerId: provider,
    contractId: contract,
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    issueDate: '2026-11-01',
    dueDate: '2026-11-10',
    totalAmount: '39.90',
    currency: 'EUR',
  })
).json.id;
const over = await A.spend('49.90', '2026-11-08', 'Debito a mais');
const before = await openCount();
await A.c.post(`/finance/bills/${invoice}/payments`, { transactionId: over });
check('o débito a mais abre um alerta', before + 1, await openCount());
const returned = await A.receive('10.00', '2026-11-15');
const settled = await A.link(returned, [over, '10.00']);
check('ligar o reembolso fecha o alerta', before, await openCount());
await A.c.post(`/finance/refunds/links/${settled.json.linkIds[0]}/unlink`, { reason: 'ensaio' });
check('desfazer reabre-o', before + 1, await openCount());
await A.link(returned, [over, '10.00']);
await A.c.del(`/finance/transactions/${returned}`, { reason: 'lançado em duplicado' });
check('anular a entrada reabre-o', before + 1, await openCount());

done();
