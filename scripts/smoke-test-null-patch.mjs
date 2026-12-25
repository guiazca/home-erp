// Sends `null` to every field of every PATCH route. A required field must be
// refused with 400; a nullable one must be accepted. Never a 5xx.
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

/** [path, fields that must refuse null, fields that accept null]. A new field belongs in one of the two lists. */
const routes = [
  [`/people/${person}`, ['displayName', 'isActive'], ['relationship']],
  ['/profile', ['displayName', 'preferences'], []],
  [
    `/finance/calendar/events/${event}`,
    ['title', 'startDate', 'kind', 'amountIsEstimate', 'isCancelled'],
    ['description', 'frequency', 'endDate', 'amount', 'currency', 'personId'],
  ],
  [`/finance/accounts/${account}`, ['name', 'openingBalance'], ['notes', 'holderPersonId', 'iban', 'institutionId', 'institutionName']],
  [`/finance/cards/${card}`, ['name', 'issuerCountry', 'institutionId'], ['lastFour', 'creditLimit', 'paymentAccountId']],
  [
    `/finance/benefit-cards/${benefit}`,
    ['name', 'openingBalance'],
    ['notes', 'issuerName', 'lastFour', 'holderPersonId', 'expectedTopUpAmount', 'expectedTopUpDay'],
  ],
  [
    `/finance/contracts/${contract}`,
    ['providerId', 'name', 'currency', 'frequency', 'startDate', 'priceType', 'toleranceAmount', 'autoRenew', 'isActive'],
    [
      'customerRef',
      'contractedAmount',
      'categoryId',
      'discountAmount',
      'endDate',
      'lockInUntil',
      'promoEndsOn',
      'noticePeriodDays',
      'notes',
    ],
  ],
  [`/finance/providers/${provider}`, ['name', 'isActive'], ['serviceType', 'country', 'notes']],
  [
    `/finance/recurring/${recurring}`,
    ['name', 'isVariable', 'frequency', 'toleranceDays', 'variancePercent', 'isActive'],
    ['categoryId', 'accountId', 'expectedAmount', 'dayOfMonth'],
  ],
  [`/finance/categorization/rules/${rule}`, ['name', 'matchType', 'pattern', 'categoryId', 'priority', 'isActive'], []],
  [`/finance/categories/${expense}`, ['name', 'isArchived'], []],
  [`/finance/investments/portfolios/${portfolio}`, ['name'], ['institutionId']],
  [`/finance/investments/assets/${asset}`, ['name', 'code'], ['issuer', 'maturityDate', 'indexer', 'rateNote']],
  [`/finance/transactions/${expenseTx}/category`, ['categoryId'], []],
];

const send = async (path, field, value) => `${field}=${(await c.patch(path, { [field]: value })).status}`;
for (const [path, required, nullable] of routes) {
  section(path.replace(/[0-9a-f-]{36}/, ':id'));
  // Only a route that exists and validates its body answers 400 here: a missing one gives 404, a lost session 401.
  check('a rota existe e valida o corpo', 'campoInexistente=400', await send(path, 'campoInexistente', 1));
  const wronglyAccepted = [];
  for (const field of required) {
    const answer = await send(path, field, null);
    if (answer !== `${field}=400`) wronglyAccepted.push(answer);
  }
  check('campos obrigatórios recusam null com 400', [], wronglyAccepted);
  const refused = [];
  for (const field of nullable) {
    const answer = await send(path, field, null);
    if (!/=2\d\d$/.test(answer)) refused.push(answer);
  }
  check('campos opcionais aceitam null, sem 5xx', [], refused);
}
done();
