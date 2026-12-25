// Smoke test dos cartões alimentação/refeição (ADR-0017) contra a API real,
// com dois households. Dados exclusivamente sintéticos; usar base descartável.
//
//   node scripts/smoke-test-benefit-cards.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, money, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done } = createChecker('cartões alimentação');
const today = new Date().toISOString().slice(0, 10);

async function household(label) {
  const c = createClient(BASE);
  await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  const categories = (await c.get('/finance/categories/flat')).json;
  const expense = categories.find((x) => x.type === 'EXPENSE' && x.parentId).id;
  const income = categories.find((x) => x.type === 'INCOME' && x.parentId).id;
  const me = (await c.get('/auth/members')).json[0].personId;
  return { c, expense, income, me };
}

const A = await household('benef-a');
const B = await household('benef-b');
const balance = async (id) => (await A.c.get('/finance/accounts')).json.find((a) => a.id === id).balance;

section('1. Autenticação e validação');
check('sem sessão = 401', 401, (await createClient(BASE).get('/finance/benefit-cards')).status);
const bad = async (body) => (await A.c.post('/finance/benefit-cards', { name: 'X', currency: 'EUR', ...body })).status;
check('número completo do cartão é recusado', 400, await bad({ lastFour: '4111111111111111' }));
check('campo desconhecido (pin) é recusado', 400, await bad({ pin: '1234' }));
check('montante como number é recusado', 400, await bad({ openingBalance: 10.5 }));
check(
  'tipo MEAL_BENEFIT não se cria em /accounts',
  400,
  (await A.c.post('/finance/accounts', { name: 'X', kind: 'ASSET', type: 'MEAL_BENEFIT', currency: 'EUR' })).status,
);

section('2. Dois cartões, saldos separados do banco');
const bank = (
  await A.c.post('/finance/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' })
).json.id;
const created = await A.c.post('/finance/benefit-cards', {
  name: 'Refeição 1',
  currency: 'EUR',
  openingBalance: '120.00',
  holderPersonId: A.me,
  lastFour: '1234',
  issuerName: 'Emissor Fictício',
});
check('criar cartão = 201', 201, created.status);
const card = created.json.id;
const card2 = (await A.c.post('/finance/benefit-cards', { name: 'Refeição 2', currency: 'EUR', openingBalance: '250.00' })).json.id;
let view = (await A.c.get('/finance/benefit-cards')).json;
check('total em benefícios', '370.000000', view.totalsByCurrency[0].balance);
let dash = (await A.c.get('/finance/dashboard/summary')).json;
check('saldo bancário do dashboard não inclui benefícios', '1000.00', money(dash.balancesByCurrency.EUR));
check('dashboard mostra benefícios à parte', '370.00', money(dash.benefitsByCurrency.EUR));
check('/finance/accounts/totals exclui benefícios', '1000.00', money((await A.c.get('/finance/accounts/totals')).json.EUR));

section('3. Carregamento, compra mista e estorno');
const load = { amount: '180.00', date: today, idempotencyKey: 'smoke-topup-0001' };
const first = await A.c.post(`/finance/benefit-cards/${card}/top-ups`, load);
const again = await A.c.post(`/finance/benefit-cards/${card}/top-ups`, load);
check('repetição devolve o mesmo movimento', first.json.id, again.json.id);
check('saldo após carregamento', '300.000000', await balance(card));
check(
  'mesma chave com outro valor = 409',
  409,
  (await A.c.post(`/finance/benefit-cards/${card}/top-ups`, { ...load, amount: '1.00' })).status,
);
let report = (await A.c.get('/finance/reports/monthly')).json;
check('carregamento não é receita', '0.000000', report.income);

const purchase = await A.c.post(`/finance/benefit-cards/${card}/purchases`, {
  amount: '65.00',
  date: today,
  description: 'Supermercado fictício',
  categoryId: A.expense,
  otherPayment: { accountId: bank, amount: '25.00' },
});
check('compra mista = 201', 201, purchase.status);
check('cartão paga 40', '260.000000', await balance(card));
check('banco paga 25', '975.000000', await balance(bank));
report = (await A.c.get('/finance/reports/monthly')).json;
check('a despesa conta 65 uma só vez', '65.000000', report.expenses);

const reversalUrl = `/finance/benefit-cards/${card}/purchases/${purchase.json.id}/reversals`;
check('estorno acima da parte do cartão = 400', 400, (await A.c.post(reversalUrl, { amount: '41.00', date: today })).status);
const reversal = await A.c.post(reversalUrl, { amount: '15.00', date: today });
check('estorno de 15 = 201', 201, reversal.status);
check('saldo após estorno', '275.000000', await balance(card));
report = (await A.c.get('/finance/reports/monthly')).json;
check('despesa líquida', '50.000000', report.expenses);
const list = (await A.c.get('/finance/transactions?limit=50')).json.items;
check('a lista identifica o estorno', purchase.json.id, list.find((t) => t.id === reversal.json.id).reversalOfId);
check('anular compra com estorno = 400', 400, (await A.c.del(`/finance/transactions/${purchase.json.id}`, { reason: 'engano' })).status);
const history = (await A.c.get(`/finance/benefit-cards/${card}/movements`)).json.movements;
check('histórico: 3 movimentos', 3, history.length);
check('saldo corrido mais recente = saldo do cartão', '275.000000', history[0].balanceAfter);

section('4. O saldo do cartão não é dinheiro livre');
const tx = (path, body) =>
  A.c.post(`/finance/transactions/${path}`, { currency: 'EUR', amount: '10.00', date: today, description: 'x', ...body });
check('receita no cartão = 400', 400, (await tx('income', { accountId: card, categoryId: A.income })).status);
check('transferência para o banco = 400', 400, (await tx('transfer', { fromAccountId: card, toAccountId: bank })).status);
check('carregamento próprio banco → cartão = 201', 201, (await tx('transfer', { fromAccountId: bank, toAccountId: card2 })).status);
check('data inválida = 400', 400, (await A.c.post(`/finance/benefit-cards/${card}/top-ups`, { amount: '1', date: '2026-02-30' })).status);
check('montante negativo = 400', 400, (await A.c.post(`/finance/benefit-cards/${card}/top-ups`, { amount: '-1', date: today })).status);

const buyWith = (extra) =>
  A.c.post(`/finance/benefit-cards/${card}/purchases`, { amount: '1.00', date: today, description: 'x', categoryId: A.expense, ...extra });
check('otherPayment como lista vazia = 400', 400, (await buyWith({ otherPayment: [] })).status);
check('montante que não cabe na coluna = 400', 400, (await buyWith({ amount: '9'.repeat(20) })).status);

section('5. Isolamento entre households');
const foreign = [
  await B.c.get(`/finance/benefit-cards/${card}/movements`),
  await B.c.patch(`/finance/benefit-cards/${card}`, { name: 'x' }),
  await B.c.post(`/finance/benefit-cards/${card}/archive`),
  await B.c.post(`/finance/benefit-cards/${card}/top-ups`, { amount: '1', date: today }),
  await B.c.post(`/finance/benefit-cards/${card}/purchases`, { amount: '1', date: today, description: 'x', categoryId: B.expense }),
  await B.c.post(reversalUrl, { amount: '1', date: today }),
  await B.c.post('/finance/benefit-cards', { name: 'x', currency: 'EUR', holderPersonId: A.me }),
];
check('todos os acessos alheios = 404', [404], [...new Set(foreign.map((r) => r.status))]);
check('B não vê cartões de A', 0, (await B.c.get('/finance/benefit-cards')).json.cards.length);
check('saldo de A intacto', '275.000000', await balance(card));

section('6. Relatório e importação');
const monthReport = (await A.c.get('/finance/benefit-cards/report')).json;
check(
  'relatório: poder de compra separa dinheiro e benefícios',
  true,
  monthReport.spendingPower.length === 1 && 'money' in monthReport.spendingPower[0] && 'benefits' in monthReport.spendingPower[0],
);
const dmy = today.split('-').reverse().join('-');
const csv = ['Data;Descricao;Montante', `${dmy};Carregamento importado;17,00`, `${dmy};Compra importada;-3,00`].join('\n');
const upload = () =>
  A.c.post('/finance/imports', {
    accountId: card2,
    filename: 'extrato.csv',
    content: csv,
    mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
  });
const confirmAll = (preview) =>
  A.c.post(`/finance/imports/${preview.json.batchId}/confirm`, {
    selections: preview.json.records.map((r) =>
      r.amount.startsWith('-') ? { recordId: r.id, categoryId: A.expense } : { recordId: r.id, benefitKind: 'TOP_UP' },
    ),
  });
const beforeImport = await balance(card2);
check('importar = 2 movimentos', 2, (await confirmAll(await upload())).json.imported);
check('saldo +14', money(Number(beforeImport) + 14), money(await balance(card2)));
check('importar o mesmo ficheiro de novo não move nada', 0, (await confirmAll(await upload())).json.imported);
check('saldo igual', money(Number(beforeImport) + 14), money(await balance(card2)));
check(
  'benefitKind inválido = 400',
  400,
  (
    await A.c.post(`/finance/imports/00000000-0000-4000-8000-000000000000/confirm`, {
      selections: [{ recordId: card, benefitKind: 'INCOME' }],
    })
  ).status,
);
check('B não vê o relatório de A', 0, (await B.c.get('/finance/benefit-cards/report')).json.cards.length);

section('7. Arquivo e reativação');
check('arquivar = 201', 201, (await A.c.post(`/finance/benefit-cards/${card}/archive`)).status);
check(
  'cartão arquivado recusa movimentos',
  400,
  (await A.c.post(`/finance/benefit-cards/${card}/top-ups`, { amount: '1', date: today })).status,
);
check('reativar = 201', 201, (await A.c.post(`/finance/benefit-cards/${card}/reactivate`)).status);

done();
