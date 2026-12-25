// Sends `null` to every field of every PATCH route. A required field must be
// refused with 4xx; a nullable one may succeed. Never a 5xx.
// Synthetic data only.   node scripts/smoke-test-null-patch.mjs [http://127.0.0.1:3333]
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const { section, check, done } = createChecker('PATCH com null nunca devolve 5xx');
const c = createClient(BASE);
await c.post('/auth/register', { email: uniqueEmail('null'), password: PASSWORD, displayName: 'Null' });
const cats = (await c.get('/finance/categories/flat')).json;
const expense = cats.find((x) => x.type === 'EXPENSE' && x.parentId).id;
const make = async (path, body) => {
  const r = await c.post(path, body);
  if (r.status >= 300) throw new Error(`${path} ${r.status} ${r.text}`);
  return r.json.id;
};
const account = await make('/finance/accounts', { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' });
const card = await make('/finance/cards', { name: 'Cartao', currency: 'EUR', closingDay: 20, dueDay: 28 });
const benefit = await make('/finance/benefit-cards', { name: 'Refeicao', currency: 'EUR' });
const provider = await make('/finance/providers', { name: 'Fornecedor' });
const contract = await make('/finance/contracts', { providerId: provider, name: 'Contrato', currency: 'EUR', startDate: '2026-01-01' });
const recurring = await make('/finance/recurring', {
  name: 'Renda',
  currency: 'EUR',
  frequency: 'MONTHLY',
  startDate: '2026-01-01',
  expectedAmount: '10.00',
});
const rule = await make('/finance/categorization/rules', { matchType: 'CONTAINS', pattern: 'abc', categoryId: expense });
const portfolio = await make('/finance/investments/portfolios', { name: 'Carteira' });
const asset = await make('/finance/investments/assets', { assetClass: 'CDB', name: 'CDB ficticio' });
const expenseTx = await make('/finance/transactions/expense', {
  accountId: account,
  categoryId: expense,
  amount: '1.00',
  currency: 'EUR',
  date: '2026-11-01',
  description: 'x',
});

const event = await make('/finance/calendar/events', { title: 'Evento', startDate: '2026-12-01' });
const person = await make('/people', { displayName: 'Pessoa' });

const routes = [
  [`/people/${person}`, ['displayName', 'relationship', 'isActive']],
  ['/profile', ['displayName', 'preferences']],
  [
    `/finance/calendar/events/${event}`,
    [
      'title',
      'startDate',
      'kind',
      'description',
      'frequency',
      'endDate',
      'amount',
      'currency',
      'amountIsEstimate',
      'personId',
      'isCancelled',
    ],
  ],
  [`/finance/accounts/${account}`, ['name', 'notes', 'openingBalance', 'holderPersonId', 'iban', 'institutionId', 'institutionName']],
  [`/finance/cards/${card}`, ['name', 'lastFour', 'creditLimit', 'issuerCountry', 'paymentAccountId', 'institutionId']],
  [
    `/finance/benefit-cards/${benefit}`,
    ['name', 'notes', 'openingBalance', 'issuerName', 'lastFour', 'holderPersonId', 'expectedTopUpAmount', 'expectedTopUpDay'],
  ],
  [
    `/finance/contracts/${contract}`,
    [
      'providerId',
      'name',
      'customerRef',
      'contractedAmount',
      'currency',
      'frequency',
      'startDate',
      'priceType',
      'categoryId',
      'discountAmount',
      'toleranceAmount',
      'endDate',
      'lockInUntil',
      'promoEndsOn',
      'autoRenew',
      'noticePeriodDays',
      'isActive',
      'notes',
    ],
  ],
  [`/finance/providers/${provider}`, ['name', 'serviceType', 'country', 'notes', 'isActive']],
  [
    `/finance/recurring/${recurring}`,
    [
      'name',
      'categoryId',
      'accountId',
      'expectedAmount',
      'isVariable',
      'frequency',
      'dayOfMonth',
      'toleranceDays',
      'variancePercent',
      'isActive',
    ],
  ],
  [`/finance/categorization/rules/${rule}`, ['name', 'matchType', 'pattern', 'categoryId', 'priority', 'isActive']],
  [`/finance/categories/${expense}`, ['name', 'isArchived']],
  [`/finance/investments/portfolios/${portfolio}`, ['name', 'institutionId']],
  [`/finance/investments/assets/${asset}`, ['name', 'code', 'issuer', 'maturityDate', 'indexer', 'rateNote']],
  [`/finance/transactions/${expenseTx}/category`, ['categoryId']],
];

for (const [path, fields] of routes) {
  section(path.replace(/[0-9a-f-]{36}/, ':id'));
  const broken = [];
  let reached = false;
  for (const field of fields) {
    const r = await c.patch(path, { [field]: null });
    if (r.status >= 500) broken.push(`${field}=${r.status}`);
    if (r.status !== 404) reached = true;
  }
  check('a rota existe', true, reached);
  check('sem 5xx', [], broken);
}
done();
