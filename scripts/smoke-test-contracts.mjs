// Contratos, fornecedores e auditoria contrato × fatura × banco contra a API
// real, com dois households. Dados exclusivamente sintéticos.
//
//   node scripts/smoke-test-contracts.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done } = createChecker('contratos');

async function household(label) {
  const c = createClient(BASE);
  await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  const expense = (await c.get('/finance/categories/flat')).json.find((x) => x.type === 'EXPENSE' && x.parentId).id;
  return { c, expense };
}
const A = await household('contr-a');
const B = await household('contr-b');

section('1. Fornecedor e contrato');
check('sem sessão = 401', 401, (await createClient(BASE).get('/finance/contracts')).status);
const provider = (await A.c.post('/finance/providers', { name: 'Telecom Ficticia' })).json.id;
check('nome repetido = 409', 409, (await A.c.post('/finance/providers', { name: 'TELECOM ficticia' })).status);
const base = { providerId: provider, name: 'Internet', currency: 'EUR', startDate: '2026-01-01', contractedAmount: '39.90' };
check('montante como number = 400', 400, (await A.c.post('/finance/contracts', { ...base, contractedAmount: 39.9 })).status);
check('tolerância negativa = 400', 400, (await A.c.post('/finance/contracts', { ...base, toleranceAmount: '-1' })).status);
check('desconto maior do que o valor = 400', 400, (await A.c.post('/finance/contracts', { ...base, discountAmount: '99' })).status);
check('data com hora = 400', 400, (await A.c.post('/finance/contracts', { ...base, startDate: '2026-01-01T10:00:00Z' })).status);
check(
  'montante que não cabe na coluna = 400',
  400,
  (await A.c.post('/finance/contracts', { ...base, contractedAmount: '9'.repeat(20) })).status,
);
const created = await A.c.post('/finance/contracts', { ...base, categoryId: A.expense, customerRef: 'REF-FICTICIA-4321' });
check('criar contrato = 201', 201, created.status);
const contract = created.json.id;
const view = (await A.c.get('/finance/contracts')).json[0];
check('referência de cliente mascarada', '****4321', view.customerRef);
check('valor esperado hoje', '39.900000', view.expectedToday);

section('2. Cenário obrigatório: contratado 39,90, debitado 49,90');
const bank = (
  await A.c.post('/finance/accounts', { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00' })
).json.id;
const expense = async (amount) =>
  (
    await A.c.post('/finance/transactions/expense', {
      accountId: bank,
      categoryId: A.expense,
      amount,
      currency: 'EUR',
      date: '2026-10-20',
      description: 'Debito ficticio',
    })
  ).json.id;
const debit = await expense('49.90');
const url = `/finance/contracts/${contract}/debits/${debit}/audit`;
const read = (await A.c.get(url)).json;
check('diferença identificada', '10.000000', read.findings[0].delta);
check('explicação', 'Contratado 39.90 EUR, debitado 49.90 EUR: diferença de 10.00 EUR.', read.findings[0].explanation);
check('ler não cria alertas', 0, (await A.c.get('/finance/inbox')).json.items.length);
check('registar cria um alerta', 1, (await A.c.post(url)).json.alerts.created);
check('repetir não cria outro', 0, (await A.c.post(url)).json.alerts.created);
check('um item na Inbox', 1, (await A.c.get('/finance/inbox')).json.items.length);
check(
  'o débito não foi alterado',
  '49.900000',
  (await A.c.get('/finance/transactions?limit=5')).json.items.find((t) => t.id === debit)?.amount,
);

section('3. Fatura e banco');
const bill = (
  await A.c.post('/finance/bills', {
    providerId: provider,
    contractId: contract,
    periodStart: '2026-10-01',
    periodEnd: '2026-10-31',
    issueDate: '2026-10-31',
    dueDate: '2026-11-05',
    totalAmount: '39.90',
    currency: 'EUR',
  })
).json.id;
check('sem débito ligado', 'PAYMENT_NOT_FOUND', (await A.c.get(`/finance/bills/${bill}/audit`)).json.status);
const paid = await expense('39.90');
check('ligar débito = 201', 201, (await A.c.post(`/finance/bills/${bill}/payments`, { transactionId: paid })).status);
check('conforme', 'CONFORMANT', (await A.c.post(`/finance/bills/${bill}/audit`)).json.status);
check('desligar = 200', 200, (await A.c.del(`/finance/bills/${bill}/payments/${paid}`)).status);
check('faturas do contrato', 1, (await A.c.get(`/finance/contracts/${contract}/bills`)).json.items.length);
check('histórico do contrato', 'contract.created', (await A.c.get(`/finance/contracts/${contract}/history`)).json.items[0].action);

section('4. Isolamento');
// Sem contrato, débito e fatura, as rotas testariam ids indefinidos e o 404 passaria por construção (L12-18).
if (!contract || !debit || !bill || !paid)
  throw new Error('preparação incompleta (contrato, débito, fatura ou pagamento): a secção de isolamento não teria alvo');
const attempts = [
  await B.c.get(url),
  await B.c.post(url),
  await B.c.get(`/finance/bills/${bill}/audit`),
  await B.c.post(`/finance/bills/${bill}/audit`),
  await B.c.post(`/finance/bills/${bill}/payments`, { transactionId: paid }),
  await B.c.del(`/finance/bills/${bill}/payments/${paid}`),
  await B.c.get(`/finance/contracts/${contract}/bills`),
  await B.c.get(`/finance/contracts/${contract}/history`),
  await B.c.patch(`/finance/contracts/${contract}`, { name: 'x' }),
  await B.c.patch(`/finance/providers/${provider}`, { name: 'x' }),
  await B.c.post('/finance/contracts', { ...base, name: 'y' }),
];
check('todos os acessos alheios = 404', [404], [...new Set(attempts.map((r) => r.status))]);
check('B não vê nada de A', [0, 0], [(await B.c.get('/finance/contracts')).json.length, (await B.c.get('/finance/providers')).json.length]);

done();
