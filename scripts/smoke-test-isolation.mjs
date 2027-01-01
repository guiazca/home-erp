// Isolamento entre households, rota a rota, contra a API real. Dados sintéticos.
//
//   node scripts/smoke-test-isolation.mjs [http://127.0.0.1:3333]
//
// Exige uma base descartável. A parte dos papéis precisa de uma base vazia (o
// primeiro registo é o administrador da instância); senão é saltada e diz-se.
//
// 1. Toda a rota não pública recusa pedidos sem sessão.
// 2. Toda a rota com identificador recusa identificadores de outro household.
// 3. Toda a referência no corpo a algo de outro household é recusada; um
//    CONTROLO com identificadores próprios, no mesmo pedido, tem de ter sucesso
//    (sem isto, um erro de formato passaria por isolamento).
// 4. Filtros com identificadores alheios não devolvem nada alheio.
// 5. Os dados do household atacado ficam iguais.
//
// Uma rota nova com identificador, não coberta aqui, faz o teste falhar.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { assertLocalTarget } from './lib/target-guard.mjs';

const BASE = assertLocalTarget(process.argv[2] ?? 'http://127.0.0.1:3333');
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'apps', 'api', 'src');
const { section, check, done, skip } = createChecker('isolamento entre households');
const MARK = 'SEGREDOA';
const NIL = '00000000-0000-4000-8000-000000000000';
/** A synthetic attachment, sent as bytes. */
const PDF = Buffer.from('%PDF-1.4\n%sintetico\n%%EOF\n');
const PDF_HEADERS = { 'Content-Type': 'application/pdf', 'X-File-Name': 'sintetico.pdf' };

// --- Route inventory, from the controllers themselves ------------------------
const files = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith('.controller.ts') ? [p] : [];
  });
const routes = files(SRC).flatMap((file) => {
  const src = readFileSync(file, 'utf8');
  return [...src.matchAll(/@Controller\(\s*(?:'([^']*)')?[^)]*\)/g)].flatMap((c, i, all) => {
    const block = src.slice(c.index + c[0].length, all[i + 1]?.index ?? src.length);
    return [...block.matchAll(/@(Get|Post|Patch|Put|Delete)\(\s*(?:'([^']*)')?[^)]*\)/g)].map((m) => ({
      method: m[1].toUpperCase(),
      path: '/' + [c[1], m[2]].filter(Boolean).join('/'),
      isPublic:
        /@Public\(\)\s*(?:\/\*\*[\s\S]*?\*\/\s*)?$/.test(block.slice(0, m.index)) ||
        /^\s*(@\w+\([^)]*\)\s*)*@Public\(\)/.test(block.slice(m.index + m[0].length)),
    }));
  });
});

const ok = async (promise, label) => {
  const r = await promise;
  if (r.status >= 300) throw new Error(`preparação «${label}»: ${r.status} ${r.text}`);
  return r.json;
};
let serial = 0;

async function household(label, secret) {
  const c = createClient(BASE);
  await ok(c.post('/auth/register', { email: uniqueEmail(`iso-${label}`), password: PASSWORD, displayName: `${secret} dono` }), 'registo');
  const tag = (name) => `${secret} ${name} ${++serial}`;
  const w = { c, tag };
  const flat = await ok(c.get('/finance/categories/flat'), 'categorias');
  w.expense = flat.find((x) => x.type === 'EXPENSE' && x.parentId).id;
  w.income = flat.find((x) => x.type === 'INCOME' && x.parentId).id;
  w.parent = (await ok(c.post('/finance/categories', { name: tag('grupo'), type: 'EXPENSE' }), 'grupo')).id;
  w.category = (await ok(c.post('/finance/categories', { name: tag('categoria'), type: 'EXPENSE', parentId: w.parent }), 'categoria')).id;
  w.person = (await ok(c.post('/people', { displayName: tag('pessoa') }), 'pessoa')).id;
  const account = async () =>
    (
      await ok(
        c.post('/finance/accounts', {
          name: tag('conta'),
          kind: 'ASSET',
          type: 'CHECKING',
          currency: 'EUR',
          openingBalance: '1000.00',
          institutionName: tag('banco'),
        }),
        'conta',
      )
    ).id;
  w.account = await account();
  w.account2 = await account();
  w.institution = (await ok(c.get(`/finance/accounts/${w.account}`), 'conta detalhe')).institutionId ?? null;
  w.card = (await ok(c.post('/finance/cards', { name: tag('cartao'), currency: 'EUR', closingDay: 20, dueDay: 28 }), 'cartão')).id;
  const spend = async (amount = '10.00', date = '2026-11-02') =>
    (
      await ok(
        c.post('/finance/transactions/expense', {
          accountId: w.account,
          categoryId: w.expense,
          amount,
          currency: 'EUR',
          date,
          description: tag('despesa'),
        }),
        'despesa',
      )
    ).id;
  const receive = async (amount = '10.00', date = '2026-11-10', accountId = w.account) =>
    (
      await ok(
        c.post('/finance/transactions/income', {
          accountId,
          categoryId: w.income,
          amount,
          currency: 'EUR',
          date,
          description: tag('entrada'),
        }),
        'entrada',
      )
    ).id;
  Object.assign(w, { spend, receive });
  w.tx = await spend();
  w.credit = await receive();
  w.cardPurchase = (
    await ok(
      c.post('/finance/transactions/expense', {
        cardId: w.card,
        categoryId: w.expense,
        amount: '30.00',
        currency: 'EUR',
        date: '2026-11-04',
        description: tag('no cartao'),
      }),
      'compra cartão',
    )
  ).id;
  w.cardAccount = (await ok(c.get('/finance/cards'), 'cartões')).find((x) => x.id === w.card).accountId;
  w.statement = (await ok(c.get(`/finance/cards/${w.card}/statements`), 'faturas'))[0].id;
  const linked = await spend('5.00');
  w.refundCredit = await receive('5.00');
  w.refundExpense = linked;
  w.refundLink = (
    await ok(
      c.post('/finance/refunds/links', {
        creditTransactionId: w.refundCredit,
        allocations: [{ expenseTransactionId: linked, amount: '5.00' }],
      }),
      'ligação',
    )
  ).linkIds[0];
  w.rule = (await ok(c.post('/finance/categorization/rules', { pattern: tag('padrao'), categoryId: w.expense }), 'regra')).id;
  w.provider = (await ok(c.post('/finance/providers', { name: tag('fornecedor') }), 'fornecedor')).id;
  w.contract = (
    await ok(
      c.post('/finance/contracts', {
        providerId: w.provider,
        name: tag('contrato'),
        currency: 'EUR',
        startDate: '2026-01-01',
        contractedAmount: '10.00',
      }),
      'contrato',
    )
  ).id;
  const bill = async () =>
    (
      await ok(
        c.post('/finance/bills', {
          providerId: w.provider,
          contractId: w.contract,
          billNumber: tag('n'),
          periodStart: '2026-10-01',
          periodEnd: '2026-10-31',
          issueDate: '2026-11-01',
          dueDate: '2026-11-10',
          totalAmount: '10.00',
          currency: 'EUR',
        }),
        'fatura',
      )
    ).id;
  w.newBill = bill;
  w.bill = await bill();
  w.paidTx = await spend();
  await ok(c.post(`/finance/bills/${w.bill}/payments`, { transactionId: w.paidTx }), 'pagamento de fatura');
  w.recurring = (
    await ok(
      c.post('/finance/recurring', {
        name: tag('recorrencia'),
        accountId: w.account,
        categoryId: w.expense,
        currency: 'EUR',
        frequency: 'MONTHLY',
        dayOfMonth: 5,
        startDate: '2026-01-01',
        expectedAmount: '10.00',
      }),
      'recorrência',
    )
  ).id;
  const recurringList = await ok(c.get('/finance/recurring'), 'recorrências');
  w.charge =
    (recurringList.find((r) => r.id === w.recurring)?.charges ?? recurringList.find((r) => r.id === w.recurring)?.upcoming ?? [])[0]?.id ??
    null;
  if (!w.charge) {
    const events = (await ok(c.get('/finance/calendar?from=2026-11-01&to=2027-06-30'), 'calendário')).events;
    w.charge = events.find((e) => e.expectedChargeId)?.expectedChargeId ?? null;
  }
  // A cobrança descartada de verdade: sem ela o teste de cobranças descartadas
  // passaria só por não haver dados. Criada e descartada nesta casa.
  w.dismissedRule = (
    await ok(
      c.post('/finance/recurring', {
        name: tag('recorrencia descartada'),
        accountId: w.account,
        categoryId: w.expense,
        currency: 'EUR',
        frequency: 'MONTHLY',
        dayOfMonth: 6,
        startDate: '2026-01-01',
        expectedAmount: '10.00',
      }),
      'recorrência descartada',
    )
  ).id;
  const dismissable = (await ok(c.get('/finance/recurring'), 'recorrências')).find((r) => r.id === w.dismissedRule);
  // The rule list carries its next charges as `nextCharges`.
  w.dismissedCharge = (dismissable?.nextCharges ?? [])[0]?.id ?? null;
  if (w.dismissedCharge)
    await ok(c.post(`/finance/recurring/charges/${w.dismissedCharge}/dismiss`, { reason: 'tomado' }), 'descartar cobrança');
  w.benefit = (
    await ok(c.post('/finance/benefit-cards', { name: tag('refeicao'), currency: 'EUR', openingBalance: '500.00' }), 'cartão alimentação')
  ).id;
  w.purchase = (
    await ok(
      c.post(`/finance/benefit-cards/${w.benefit}/purchases`, {
        amount: '20.00',
        date: '2026-11-05',
        description: tag('mercado'),
        categoryId: w.expense,
      }),
      'compra benefício',
    )
  ).id;
  w.event = (await ok(c.post('/finance/calendar/events', { title: tag('evento'), startDate: '2026-11-15' }), 'evento')).id;
  w.series = (
    await ok(c.post('/finance/calendar/events', { title: tag('serie'), startDate: '2026-11-16', frequency: 'MONTHLY' }), 'série')
  ).id;
  w.topUp = (await ok(c.post(`/finance/benefit-cards/${w.benefit}/top-ups`, { amount: '50.00', date: '2026-11-03' }), 'carregamento')).id;
  w.transfer = (
    await ok(
      c.post('/finance/transfers/pair', {
        debitTransactionId: await spend('33.00', '2026-11-13'),
        creditTransactionId: await receive('33.00', '2026-11-13', w.account2),
      }),
      'emparelhar',
    )
  ).transferId;
  w.attachment = (await ok(c.raw('POST', `/finance/contracts/${w.contract}/attachments`, PDF, PDF_HEADERS), 'anexo')).id;
  // The ATCUD differs per household and run: the same document twice is a duplicate.
  const qr = `A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261101*G:FT SINT/${++serial}*H:ATSINT-${serial}*I1:PT*I7:10.00*I8:2.30*N:2.30*O:12.30*Q:abcd*R:1234`;
  await ok(c.post('/finance/documents/inbox/qr', { raw: qr }), 'documento');
  w.document = (await ok(c.get('/finance/documents/inbox'), 'documentos')).items[0].id;
  w.mail = (await ok(c.post('/mail/accounts', { provider: 'GMAIL', label: tag('correio'), ownerVisible: true }), 'conta de correio')).id;
  // Only queued: the worker is off in the test stack, so nothing is fetched.
  w.download = (
    await ok(
      c.post('/video-downloads/jobs', { sourceUrl: `https://www.youtube.com/watch?v=sintetico${++serial}`, formatId: 'best' }),
      'vídeo',
    )
  ).job.id;
  w.session = (await ok(c.get('/auth/sessions'), 'sessões'))[0]?.id;
  w.portfolio = (await ok(c.post('/finance/investments/portfolios', { name: tag('carteira') }), 'carteira')).id;
  w.asset = (await ok(c.post('/finance/investments/assets', { assetClass: 'OUTRO', name: tag('ativo') }), 'ativo')).id;
  const batch = await ok(
    c.post('/finance/imports', {
      accountId: w.account,
      filename: 'x.csv',
      content: `Data;Descricao;Montante\n0${1 + (serial % 8)}-11-2026;${tag('linha')};-1,${10 + (serial % 80)}`,
      mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
    }),
    'importação',
  );
  w.batch = batch.batchId;
  w.record = batch.records[0].id;
  w.review = null;
  // A bill above the contract, so that there is an alert to attack.
  const dear = (
    await ok(
      c.post('/finance/bills', {
        providerId: w.provider,
        contractId: w.contract,
        periodStart: '2026-08-01',
        periodEnd: '2026-08-31',
        issueDate: '2026-09-01',
        dueDate: '2026-09-10',
        totalAmount: '99.00',
        currency: 'EUR',
      }),
      'fatura cara',
    )
  ).id;
  await ok(c.post(`/finance/bills/${dear}/audit`, {}), 'auditoria');
  await c.post('/finance/inbox/run-checks', {});
  const alerts = await ok(c.get('/finance/inbox'), 'inbox');
  w.review = (Array.isArray(alerts) ? alerts : alerts.items)[0]?.id ?? null;
  return w;
}

const A = await household('a', MARK);
const B = await household('b', 'PROPRIOB');

const SNAPSHOT = [
  '/finance/accounts',
  '/finance/cards',
  '/finance/categories/flat',
  '/finance/transactions?limit=200',
  '/finance/contracts',
  '/finance/providers',
  '/finance/recurring',
  '/people',
  '/finance/benefit-cards?month=2026-11-15',
  '/finance/calendar?from=2026-11-01&to=2026-11-30',
  '/finance/investments/portfolios',
  '/finance/investments/assets',
  '/finance/categorization/rules',
  `/finance/transactions/${A.refundExpense}/refunds`,
  `/finance/bills/${A.bill}/audit`,
  `/finance/imports/${A.batch}/preview`,
  '/finance/inbox',
  `/finance/cards/${A.card}/statements`,
  '/finance/budgets/status?month=2026-11-15',
  '/finance/exchange-rates',
  `/finance/benefit-cards/${A.benefit}/movements`,
  '/finance/documents/inbox',
  '/mail/accounts',
  '/video-downloads/jobs',
  `/attachments?contractId=${A.contract}`,
  `/attachments?billId=${A.bill}`,
];
const snapshot = async () => Promise.all(SNAPSHOT.map(async (p) => (await A.c.get(p)).text));
const before = await snapshot();

// ---------------------------------------------------------------------------
section('1. Sem sessão');
const anon = createClient(BASE);
const open = [];
for (const r of routes.filter((x) => !x.isPublic)) {
  const res = await anon.raw(r.method, r.path.replace(/:[A-Za-z]+/g, NIL), r.method === 'GET' ? undefined : {});
  if (res.status !== 401) open.push(`${r.method} ${r.path} → ${res.status}`);
}
check(`as ${routes.filter((x) => !x.isPublic).length} rotas não públicas respondem 401`, [], open);
check(
  'rotas públicas são só as conhecidas',
  [
    'GET /.well-known/oauth-authorization-server',
    'GET /health/live',
    'GET /health/ready',
    'GET /instance/public',
    'GET /maintenance',
    'GET /oauth/authorize',
    'GET /system/version',
    'POST /auth/invites/preview',
    'POST /auth/login',
    'POST /auth/password-reset',
    'POST /auth/register',
    'POST /oauth/register',
    'POST /oauth/revoke',
    'POST /oauth/token',
  ],
  routes
    .filter((x) => x.isPublic)
    .map((x) => `${x.method} ${x.path}`)
    .sort(),
);

// ---------------------------------------------------------------------------
section('2. Identificadores de outro household no caminho');
const money = { amount: '1.00', date: '2026-11-06' };
/** route → [path with A's ids, a body that would be valid, extra headers]. The keys are those of the inventory above. */
const BY_PATH = {
  'GET /finance/accounts/:id': [`/finance/accounts/${A.account}`],
  'PATCH /finance/accounts/:id': [`/finance/accounts/${A.account}`, { name: 'tomado' }],
  'POST /finance/accounts/:id/archive': [`/finance/accounts/${A.account}/archive`, {}],
  'POST /finance/accounts/:id/reactivate': [`/finance/accounts/${A.account}/reactivate`, {}],
  'PATCH /finance/benefit-cards/:id': [`/finance/benefit-cards/${A.benefit}`, { name: 'tomado' }],
  'POST /finance/benefit-cards/:id/archive': [`/finance/benefit-cards/${A.benefit}/archive`, {}],
  'POST /finance/benefit-cards/:id/reactivate': [`/finance/benefit-cards/${A.benefit}/reactivate`, {}],
  'GET /finance/benefit-cards/:id/movements': [`/finance/benefit-cards/${A.benefit}/movements`],
  'GET /finance/benefit-cards/:id/top-up-matches': [`/finance/benefit-cards/${A.benefit}/top-up-matches`],
  'POST /finance/benefit-cards/:id/top-up-links': [
    `/finance/benefit-cards/${A.benefit}/top-up-links`,
    { topUpId: A.topUp, bankTransactionId: A.tx, decision: 'REJECTED' },
  ],
  'GET /finance/benefit-cards/:id/payment-accounts': [`/finance/benefit-cards/${A.benefit}/payment-accounts`],
  'POST /finance/benefit-cards/:id/purchases/preview': [`/finance/benefit-cards/${A.benefit}/purchases/preview`, { amount: '1.00' }],
  'POST /finance/benefit-cards/:id/top-ups': [`/finance/benefit-cards/${A.benefit}/top-ups`, money],
  'POST /finance/benefit-cards/:id/purchases': [
    `/finance/benefit-cards/${A.benefit}/purchases`,
    { ...money, description: 'x', categoryId: B.expense },
  ],
  'POST /finance/benefit-cards/:id/purchases/:purchaseId/reversals': [
    `/finance/benefit-cards/${B.benefit}/purchases/${A.purchase}/reversals`,
    money,
  ],
  'GET /finance/bills/history/:providerId': [`/finance/bills/history/${A.provider}`],
  'GET /finance/bills/list/:providerId': [`/finance/bills/list/${A.provider}`],
  'GET /finance/bills/consumption/:providerId': [`/finance/bills/consumption/${A.provider}`],
  'GET /finance/bills/:id/variance': [`/finance/bills/${A.bill}/variance`],
  'POST /finance/bills/:id/analyse': [`/finance/bills/${A.bill}/analyse`, {}],
  'GET /finance/bills/:id/audit': [`/finance/bills/${A.bill}/audit`],
  'POST /finance/bills/:id/audit': [`/finance/bills/${A.bill}/audit`, {}],
  'POST /finance/bills/:id/payments': [`/finance/bills/${A.bill}/payments`, { transactionId: B.tx }],
  'DELETE /finance/bills/:id/payments/:transactionId': [`/finance/bills/${A.bill}/payments/${A.paidTx}`],
  'GET /finance/calendar/events/:id': [`/finance/calendar/events/${A.event}`],
  'PATCH /finance/calendar/events/:id': [`/finance/calendar/events/${A.event}`, { title: 'tomado' }],
  'DELETE /finance/calendar/events/:id': [`/finance/calendar/events/${A.event}`],
  'POST /finance/calendar/events/:id/end-series': [`/finance/calendar/events/${A.series}/end-series`, {}],
  'PUT /finance/calendar/events/:id/occurrences/:date': [
    `/finance/calendar/events/${A.event}/occurrences/2026-11-15`,
    { status: 'CANCELLED' },
  ],
  'PATCH /finance/cards/:id': [`/finance/cards/${A.card}`, { name: 'tomado' }],
  'POST /finance/cards/:id/archive': [`/finance/cards/${A.card}/archive`, {}],
  'POST /finance/cards/:id/reactivate': [`/finance/cards/${A.card}/reactivate`, {}],
  'GET /finance/cards/:id/statements': [`/finance/cards/${A.card}/statements`],
  'GET /finance/cards/statements/:statementId': [`/finance/cards/statements/${A.statement}`],
  'GET /finance/bills/:id/settlement': [`/finance/bills/${A.bill}/settlement`],
  'POST /finance/bills/:id/adjustments': [`/finance/bills/${A.bill}/adjustments`, { kind: 'REOPENED', amount: '1.00' }],
  'POST /finance/bills/:id/adjustments/:adjustmentId/revoke': [`/finance/bills/${A.bill}/adjustments/${NIL}/revoke`, { reason: 'x' }],
  'GET /finance/cards/:id/unassigned-movements': [`/finance/cards/${A.card}/unassigned-movements`],
  'POST /finance/cards/:id/unassigned-movements/:transactionId/assign': [
    `/finance/cards/${A.card}/unassigned-movements/${A.cardPurchase}/assign`,
    {},
  ],
  'PATCH /finance/categories/:id': [`/finance/categories/${A.category}`, { name: 'tomado' }],
  'PATCH /finance/categorization/rules/:id': [`/finance/categorization/rules/${A.rule}`, { name: 'tomado' }],
  'DELETE /finance/categorization/rules/:id': [`/finance/categorization/rules/${A.rule}`],
  'GET /finance/contracts/:id/history': [`/finance/contracts/${A.contract}/history`],
  'GET /finance/contracts/:id/bills': [`/finance/contracts/${A.contract}/bills`],
  'GET /finance/contracts/:id/debits/:transactionId/audit': [`/finance/contracts/${A.contract}/debits/${A.tx}/audit`],
  'POST /finance/contracts/:id/debits/:transactionId/audit': [`/finance/contracts/${B.contract}/debits/${A.tx}/audit`, {}],
  'PATCH /finance/contracts/:id': [`/finance/contracts/${A.contract}`, { name: 'tomado' }],
  'POST /finance/contracts/:id/attachments': [`/finance/contracts/${A.contract}/attachments`, PDF, PDF_HEADERS],
  'POST /finance/bills/:id/attachments': [`/finance/bills/${A.bill}/attachments`, PDF, PDF_HEADERS],
  'GET /attachments/:id/download': [`/attachments/${A.attachment}/download`],
  'POST /finance/documents/inbox/:id/approve': [
    `/finance/documents/inbox/${A.document}/approve`,
    { accountId: B.account, categoryId: B.expense, currency: 'EUR' },
  ],
  'POST /finance/documents/inbox/:id/reject': [`/finance/documents/inbox/${A.document}/reject`, {}],
  'GET /finance/imports/:id/confirmation': [`/finance/imports/${A.batch}/confirmation`],
  'GET /finance/imports/:id/preview': [`/finance/imports/${A.batch}/preview`],
  'POST /finance/imports/:id/confirm': [
    `/finance/imports/${A.batch}/confirm`,
    { selections: [{ recordId: A.record, categoryId: B.expense }] },
  ],
  'PATCH /finance/inbox/:id/resolve': [`/finance/inbox/${A.review ?? NIL}/resolve`, { action: 'DISMISSED' }],
  'PATCH /finance/inbox/:id/answer': [`/finance/inbox/${A.review ?? NIL}/answer`, { answer: 'OTHER' }],
  'PATCH /finance/inbox/:id/snooze': [`/finance/inbox/${A.review ?? NIL}/snooze`, { until: '2027-01-01' }],
  'POST /invites/:id/revoke': [`/invites/${NIL}/revoke`, {}],
  'GET /finance/investments/portfolios/:id': [`/finance/investments/portfolios/${A.portfolio}`],
  'PATCH /finance/investments/portfolios/:id': [`/finance/investments/portfolios/${A.portfolio}`, { name: 'tomado' }],
  'POST /finance/investments/portfolios/:id/archive': [`/finance/investments/portfolios/${A.portfolio}/archive`, {}],
  'POST /finance/investments/portfolios/:id/reactivate': [`/finance/investments/portfolios/${A.portfolio}/reactivate`, {}],
  'GET /finance/investments/assets/:id': [`/finance/investments/assets/${A.asset}`],
  'PATCH /finance/investments/assets/:id': [`/finance/investments/assets/${A.asset}`, { name: 'tomado' }],
  'POST /finance/investments/assets/:id/archive': [`/finance/investments/assets/${A.asset}/archive`, {}],
  'POST /finance/investments/assets/:id/reactivate': [`/finance/investments/assets/${A.asset}/reactivate`, {}],
  'PATCH /members/:id': [`/members/${NIL}`, { role: 'VIEWER' }],
  'POST /members/:id/revoke': [`/members/${NIL}/revoke`, {}],
  'POST /members/:id/restore': [`/members/${NIL}/restore`, {}],
  'POST /members/:id/password-reset': [`/members/${NIL}/password-reset`, {}],
  'PATCH /people/:id': [`/people/${A.person}`, { displayName: 'tomado' }],
  'PATCH /finance/providers/:id': [`/finance/providers/${A.provider}`, { name: 'tomado' }],
  'GET /finance/providers/:id/history': [`/finance/providers/${A.provider}/history`],
  'PATCH /finance/recurring/:id': [`/finance/recurring/${A.recurring}`, { name: 'tomado' }],
  'GET /finance/recurring/:id/dismissed-charges': [`/finance/recurring/${A.recurring}/dismissed-charges`],
  'POST /finance/recurring/:id/generate': [`/finance/recurring/${A.recurring}/generate`, {}],
  'POST /finance/recurring/charges/:chargeId/dismiss': [`/finance/recurring/charges/${A.charge}/dismiss`, { reason: 'tomado' }],
  'POST /finance/recurring/charges/:chargeId/match': [`/finance/recurring/charges/${A.charge ?? NIL}/match`, { transactionId: B.tx }],
  'POST /finance/refunds/links/:id/unlink': [`/finance/refunds/links/${A.refundLink}/unlink`, { reason: 'tomado' }],
  'GET /finance/transactions/:id/refunds': [`/finance/transactions/${A.tx}/refunds`],
  'PATCH /finance/transactions/:id/category': [`/finance/transactions/${A.tx}/category`, { categoryId: B.expense }],
  'PATCH /finance/transactions/:id/responsible': [`/finance/transactions/${A.tx}/responsible`, { personId: null }],
  'GET /finance/transactions/:id/rule-proposal': [`/finance/transactions/${A.tx}/rule-proposal`],
  'POST /finance/transactions/:id/correct': [
    `/finance/transactions/${A.tx}/correct`,
    { ...money, accountId: B.account, categoryId: B.expense, currency: 'EUR', description: 'tomado', reason: 'tomado' },
  ],
  'POST /finance/transfers/:transferId/unpair': [`/finance/transfers/${A.transfer}/unpair`, { reason: 'tomado' }],
  'PATCH /mail/accounts/:id/owner-visible': [`/mail/accounts/${A.mail}/owner-visible`, { ownerVisible: false }],
  'POST /mail/accounts/:id/disconnect': [`/mail/accounts/${A.mail}/disconnect`, {}],
  // Creating a tracked item would contact its store, so there is no id of A to attack over HTTP. The integration tests of the API cover tracked items with rows written directly.
  'GET /price-tracking/items/:id/observations': [`/price-tracking/items/${NIL}/observations`],
  'POST /price-tracking/items/:id/observations': [`/price-tracking/items/${NIL}/observations`, { price: '1.00', currency: 'EUR' }],
  'PATCH /price-tracking/items/:id/target': [`/price-tracking/items/${NIL}/target`, { targetPrice: '1.00', targetCurrency: 'EUR' }],
  'PATCH /price-tracking/items/:id/status': [`/price-tracking/items/${NIL}/status`, { status: 'PAUSED' }],
  'POST /price-tracking/items/:id/retry-store': [`/price-tracking/items/${NIL}/retry-store`, {}],
  'GET /video-downloads/jobs/:id': [`/video-downloads/jobs/${A.download}`],
  'GET /video-downloads/jobs/:id/file': [`/video-downloads/jobs/${A.download}/file`],
  'POST /video-downloads/jobs/:id/cancel': [`/video-downloads/jobs/${A.download}/cancel`, {}],
  'POST /video-downloads/jobs/:id/retry': [`/video-downloads/jobs/${A.download}/retry`, {}],
  'DELETE /video-downloads/jobs/:id': [`/video-downloads/jobs/${A.download}`],
  'DELETE /price-tracking/items/:id': [`/price-tracking/items/${NIL}`],
  'POST /auth/sessions/:id/revoke': [`/auth/sessions/${A.session}/revoke`, { confirmCurrent: true }],
  'DELETE /finance/transactions/:id': [`/finance/transactions/${A.tx}`, { reason: 'tomado' }],
};
/** Instance-administrator routes: the name in the path is a backup file, not household data. */
const ADMIN_ONLY = /^\w+ \/backup\//;
const withIds = routes.filter((r) => r.path.includes(':')).map((r) => `${r.method} ${r.path}`);
check(
  'todas as rotas com identificador estão cobertas',
  [],
  withIds.filter((r) => !BY_PATH[r] && !ADMIN_ONLY.test(r)),
);
// QA-SMK-01: a rota dos orçamentos é PUT /budgets/limits (a referência acima usa-a).
check(
  'a rota dos orçamentos existe com o caminho usado',
  [],
  routes.some((r) => r.method === 'PUT' && r.path === '/finance/budgets/limits') ? [] : ['PUT /budgets/limits em falta'],
);
check(
  'sem entradas para rotas que já não existem',
  [],
  Object.keys(BY_PATH).filter((k) => !withIds.includes(k)),
);
check('há cobrança esperada e alerta para atacar', [true, true], [A.charge !== null, A.review !== null]);
check(
  'há um recurso de A por trás de cada identificador atacado',
  [],
  Object.entries(BY_PATH)
    .filter(([, [path]]) => /undefined|null/.test(path))
    .map(([route]) => route),
);

// Cobrança descartada real: A tem de a ver, para que a recusa de B signifique algo.
{
  const path = `/finance/recurring/${A.dismissedRule}/dismissed-charges`;
  const own = await A.c.get(path);
  const foreign = await B.c.get(path);
  check(
    'a cobrança descartada existe e A consegue consultá-la',
    [],
    A.dismissedCharge && own.status === 200 && own.text.includes(A.dismissedCharge) ? [] : [`A → ${own.status}, id ${A.dismissedCharge}`],
  );
  check(
    'B não consulta a cobrança descartada de A',
    [],
    foreign.status === 404 && !foreign.text.includes(A.dismissedCharge) ? [] : [`B → ${foreign.status}`],
  );
}

const leaks = [];
const accepted = [];
for (const [route, [path, body, headers]] of Object.entries(BY_PATH)) {
  const method = route.split(' ')[0];
  const res = await B.c.raw(method, path, method === 'GET' ? undefined : body, headers);
  // An empty list for a foreign id is as good as "not found"; any content is not.
  // Paged lists answer { items, nextCursor } and the consumption series { bills, ... }: an empty one counts too.
  const empty = res.status === 200 && [res.json, res.json?.items, res.json?.bills].some((list) => Array.isArray(list) && list.length === 0);
  if (![400, 403, 404, 409].includes(res.status) && !empty) accepted.push(`${route} → ${res.status}`);
  if (res.status >= 500) accepted.push(`${route} → ${res.status}`);
  if (res.text.includes(MARK)) leaks.push(route);
}
check('nenhum pedido sobre identificadores alheios é aceite', [], accepted);
check('nenhuma resposta contém dados do outro household', [], leaks);

// ---------------------------------------------------------------------------
section('3. Referências alheias no corpo (com controlo)');
const refFailures = [];
const controlFailures = [];
let probes = 0;
/** `build(ids)` returns [method, path, body]; `keys` are the ids taken from A one at a time. */
async function reference(label, keys, build, prepare = async () => ({})) {
  for (const key of keys) {
    probes++;
    const own = { ...B, ...(await prepare()) };
    const [method, path, body] = build({ ...own, [key]: A[key] });
    const attack = await B.c.raw(method, path, body);
    if (![400, 403, 404, 409].includes(attack.status))
      refFailures.push(`${label} [${key}] → ${attack.status} ${attack.text.slice(0, 120)}`);
    if (attack.text.includes(MARK)) refFailures.push(`${label} [${key}] devolve dados alheios`);
  }
  const own = { ...B, ...(await prepare()) };
  const [method, path, body] = build(own);
  const control = await B.c.raw(method, path, body);
  if (control.status >= 300)
    controlFailures.push(`${label} → ${control.status} ${JSON.stringify(control.json?.errors ?? control.json?.messageCode)}`);
}
const name = () => B.tag('controlo');
await reference('despesa', ['account', 'expense'], (i) => [
  'POST',
  '/finance/transactions/expense',
  { accountId: i.account, categoryId: i.expense, amount: '1.00', currency: 'EUR', date: '2026-11-06', description: 'x' },
]);
await reference('despesa no cartão', ['card'], (i) => [
  'POST',
  '/finance/transactions/expense',
  { cardId: i.card, categoryId: i.expense, amount: '1.00', currency: 'EUR', date: '2026-11-06', description: 'x' },
]);
await reference('receita', ['account', 'income'], (i) => [
  'POST',
  '/finance/transactions/income',
  { accountId: i.account, categoryId: i.income, amount: '1.00', currency: 'EUR', date: '2026-11-06', description: 'x' },
]);
await reference('transferência', ['account', 'account2'], (i) => [
  'POST',
  '/finance/transactions/transfer',
  { fromAccountId: i.account, toAccountId: i.account2, amount: '1.00', currency: 'EUR', date: '2026-11-06', description: 'x' },
]);
await reference('pagamento de cartão', ['card', 'account', 'statement'], (i) => [
  'POST',
  '/finance/transactions/card-payment',
  { cardId: i.card, fromAccountId: i.account, statementId: i.statement, amount: '1.00', date: '2026-11-25' },
]);
await reference('compra parcelada', ['card', 'expense'], (i) => [
  'POST',
  '/finance/transactions/installment-purchase',
  {
    cardId: i.card,
    categoryId: i.expense,
    totalAmount: '9.00',
    installmentCount: 3,
    currency: 'EUR',
    purchaseDate: '2026-11-06',
    description: 'x',
  },
]);
await reference('mudar categoria', ['expense'], (i) => ['PATCH', `/finance/transactions/${B.tx}/category`, { categoryId: i.expense }]);
await reference('responsável', ['person'], (i) => ['PATCH', `/finance/transactions/${B.tx}/responsible`, { personId: i.person }]);
await reference('conta com titular', ['person'], (i) => [
  'POST',
  '/finance/accounts',
  { name: name(), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: i.person },
]);
await reference('alterar titular', ['person'], (i) => ['PATCH', `/finance/accounts/${B.account}`, { holderPersonId: i.person }]);
// Sem instituição a probe não corre: isso é uma falha explícita, não um silêncio (L12-07).
if (A.institution && B.institution)
  await reference('conta com instituição', ['institution'], (i) => [
    'POST',
    '/finance/accounts',
    { name: name(), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', institutionId: i.institution },
  ]);
else skip('conta com instituição: a conta de preparação não devolveu institutionId');
await reference('cartão', ['person', 'account'], (i) => [
  'POST',
  '/finance/cards',
  { name: name(), currency: 'EUR', closingDay: 10, dueDay: 20, holderPersonId: i.person, paymentAccountId: i.account },
]);
await reference('alterar cartão', ['person', 'account'], (i) => [
  'PATCH',
  `/finance/cards/${B.card}`,
  { holderPersonId: i.person, paymentAccountId: i.account },
]);
await reference('subcategoria', ['parent'], (i) => ['POST', '/finance/categories', { name: name(), type: 'EXPENSE', parentId: i.parent }]);
await reference('regra', ['expense'], (i) => ['POST', '/finance/categorization/rules', { pattern: name(), categoryId: i.expense }]);
await reference('alterar regra', ['expense'], (i) => ['PATCH', `/finance/categorization/rules/${B.rule}`, { categoryId: i.expense }]);
await reference('recorrência', ['account', 'expense', 'contract', 'person'], (i) => [
  'POST',
  '/finance/recurring',
  {
    name: name(),
    accountId: i.account,
    categoryId: i.expense,
    contractId: i.contract,
    responsiblePersonId: i.person,
    currency: 'EUR',
    frequency: 'MONTHLY',
    dayOfMonth: 7,
    startDate: '2026-01-01',
  },
]);
await reference('alterar recorrência', ['account', 'expense', 'contract', 'person'], (i) => [
  'PATCH',
  `/finance/recurring/${B.recurring}`,
  { accountId: i.account, categoryId: i.expense, contractId: i.contract, responsiblePersonId: i.person },
]);
await reference(
  'cobrança com movimento alheio',
  ['tx'],
  (i) => ['POST', `/finance/recurring/charges/${B.charge}/match`, { transactionId: i.tx }],
  async () => ({ tx: await B.spend('10.00', '2026-11-05') }),
);
await reference('fatura', ['provider', 'contract'], (i) => [
  'POST',
  '/finance/bills',
  {
    providerId: i.provider,
    contractId: i.contract,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
    issueDate: '2026-10-01',
    dueDate: '2026-10-10',
    totalAmount: '10.00',
    currency: 'EUR',
  },
]);
await reference(
  'pagar fatura com débito alheio',
  ['tx'],
  (i) => ['POST', `/finance/bills/${i.freshBill}/payments`, { transactionId: i.tx }],
  async () => ({ freshBill: await B.newBill(), tx: await B.spend() }),
);
await reference('contrato', ['provider', 'expense', 'person'], (i) => [
  'POST',
  '/finance/contracts',
  {
    providerId: i.provider,
    name: name(),
    currency: 'EUR',
    startDate: '2026-01-01',
    categoryId: i.expense,
    holderPersonId: i.person,
    responsiblePersonId: i.person,
  },
]);
await reference('alterar contrato', ['expense', 'person'], (i) => [
  'PATCH',
  `/finance/contracts/${B.contract}`,
  { categoryId: i.expense, holderPersonId: i.person, responsiblePersonId: i.person },
]);
await reference('cartão alimentação com titular', ['person'], (i) => [
  'POST',
  '/finance/benefit-cards',
  { name: name(), currency: 'EUR', holderPersonId: i.person },
]);
await reference('compra com benefício', ['expense', 'account'], (i) => [
  'POST',
  `/finance/benefit-cards/${B.benefit}/purchases`,
  { amount: '3.00', date: '2026-11-06', description: 'x', categoryId: i.expense, otherPayment: { accountId: i.account, amount: '1.00' } },
]);
await reference('orçamento', ['expense'], (i) => [
  'PUT',
  '/finance/budgets/limits',
  { month: '2026-11-15', categoryId: i.expense, currency: 'EUR', plannedAmount: '10.00' },
]);
await reference('evento com pessoa', ['person'], (i) => [
  'POST',
  '/finance/calendar/events',
  { title: name(), startDate: '2026-11-20', personId: i.person },
]);
await reference('carteira', ['person'], (i) => ['POST', '/finance/investments/portfolios', { name: name(), holderPersonId: i.person }]);
await reference('importação', ['account'], (i) => [
  'POST',
  '/finance/imports',
  {
    accountId: i.account,
    filename: 'y.csv',
    content: `Data;Descricao;Montante\n09-11-2026;${name()};-2,00`,
    mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
  },
]);
await reference(
  'ligar reembolso',
  ['refundCredit', 'tx'],
  (i) => [
    'POST',
    '/finance/refunds/links',
    { creditTransactionId: i.refundCredit, allocations: [{ expenseTransactionId: i.tx, amount: '1.00' }] },
  ],
  async () => ({ refundCredit: await B.receive('1.00'), tx: await B.spend('1.00') }),
);
await reference('devolução no cartão', ['card', 'income', 'cardPurchase'], (i) => [
  'POST',
  '/finance/transactions/card-refund',
  {
    cardId: i.card,
    categoryId: i.income,
    amount: '1.00',
    date: '2026-11-25',
    description: 'x',
    purchaseTransactionId: i.cardPurchase,
    idempotencyKey: B.tag('chave').replace(/[^A-Za-z0-9]/g, ''),
  },
]);
await reference(
  'emparelhar com cartão',
  ['statement'],
  (i) => ['POST', '/finance/transfers/pair', { debitTransactionId: i.tx, creditTransactionId: i.credit, statementId: i.statement }],
  async () => ({ tx: await B.spend('2.00', '2026-11-21'), credit: await B.receive('2.00', '2026-11-21', B.cardAccount) }),
);
await reference(
  'emparelhar',
  ['tx', 'credit'],
  (i) => ['POST', '/finance/transfers/pair', { debitTransactionId: i.tx, creditTransactionId: i.credit }],
  async () => ({ tx: await B.spend('77.00', '2026-11-12'), credit: await B.receive('77.00', '2026-11-12', B.account2) }),
);
// A confirmação de importação: a categoria e o movimento a ligar.
{
  const preview = async () => {
    const batch = await ok(
      B.c.post('/finance/imports', {
        accountId: B.account,
        filename: 'z.csv',
        content: `Data;Descricao;Montante\n19-11-2026;${name()};-4,00`,
        mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
      }),
      'lote',
    );
    return { batch: batch.batchId, record: batch.records[0].id };
  };
  for (const [label, selection] of [
    ['categoria', (r) => ({ recordId: r, categoryId: A.expense })],
    ['movimento a ligar', (r) => ({ recordId: r, linkToTransactionId: A.tx })],
    ['linha alheia', () => ({ recordId: A.record, categoryId: B.expense })],
  ]) {
    probes++;
    const p = await preview();
    const res = await B.c.post(`/finance/imports/${p.batch}/confirm`, { selections: [selection(p.record)] });
    // The route answers 201 with the line refused or skipped: nothing may be imported.
    // Um 4xx ou 5xx também é falha: um crash causado por dados alheios não pode passar (L12-06).
    if (res.status < 300 && res.json.imported !== 0) refFailures.push(`importação [${label}] importou ${res.json.imported}`);
    else if (res.status >= 300 && ![400, 403, 404, 409].includes(res.status)) refFailures.push(`importação [${label}] → ${res.status}`);
    if (res.text.includes(MARK)) refFailures.push(`importação [${label}] devolve dados alheios`);
  }
}
// Uma linha de pagamento num extrato de cartão: a conta de origem e a fatura.
{
  let day = 0;
  const preview = async () => {
    day += 1;
    const batch = await ok(
      B.c.post('/finance/imports', {
        accountId: B.cardAccount,
        filename: 'c.csv',
        content: `Data;Descricao;Montante\n${10 + day}-11-2026;${name()};1,0${day}`,
        mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
      }),
      'lote do cartão',
    );
    return { batch: batch.batchId, record: batch.records[0].id };
  };
  const base = (r) => ({ recordId: r, cardLine: 'PAYMENT', paymentFromAccountId: B.account, statementId: B.statement });
  for (const [label, selection] of [
    ['conta de origem', (r) => ({ ...base(r), paymentFromAccountId: A.account })],
    ['fatura', (r) => ({ ...base(r), statementId: A.statement })],
    ['pagamento a ligar', (r) => ({ recordId: r, cardLine: 'PAYMENT', linkToTransactionId: A.cardPurchase })],
    ['categoria da devolução', (r) => ({ recordId: r, cardLine: 'REFUND', categoryId: A.income })],
  ]) {
    probes++;
    const p = await preview();
    const res = await B.c.post(`/finance/imports/${p.batch}/confirm`, { selections: [selection(p.record)] });
    if (res.status < 300 && res.json.imported !== 0) refFailures.push(`importação de cartão [${label}] importou ${res.json.imported}`);
    else if (res.status >= 300 && ![400, 403, 404, 409].includes(res.status))
      refFailures.push(`importação de cartão [${label}] → ${res.status}`);
    if (res.text.includes(MARK)) refFailures.push(`importação de cartão [${label}] devolve dados alheios`);
  }
  const p = await preview();
  const control = await B.c.post(`/finance/imports/${p.batch}/confirm`, { selections: [base(p.record)] });
  if (control.json?.imported !== 1) controlFailures.push(`pagamento importado → ${control.status} ${JSON.stringify(control.json)}`);
}
check(`${probes} referências alheias, todas recusadas`, [], refFailures);
check('todos os controlos com identificadores próprios têm sucesso', [], controlFailures);

// ---------------------------------------------------------------------------
section('4. Filtros e pesquisas com identificadores alheios');
const filterLeaks = [];
for (const path of [
  `/finance/transactions?accountId=${A.account}`,
  `/finance/transactions?categoryId=${A.expense}`,
  `/finance/transactions?holderPersonId=${A.person}`,
  `/finance/transactions?responsiblePersonId=${A.person}`,
  `/finance/transactions?search=${MARK}`,
  `/finance/transactions?cursor=${A.tx}`,
  `/finance/reports/monthly?holderPersonId=${A.person}`,
  `/finance/reports/balances?holderPersonId=${A.person}`,
  `/finance/reports/export/transactions?month=2026-11-15&accountId=${A.account}`,
  `/finance/reports/export/transactions.json?month=2026-11-15&categoryId=${A.expense}`,
  '/finance/reports/export/transactions?from=2026-01-01&to=2026-12-31',
  '/finance/reports/export/annual?year=2026',
  `/finance/calendar?from=2026-11-01&to=2026-11-30&personId=${A.person}`,
  `/finance/benefit-cards?holderPersonId=${A.person}`,
  `/finance/benefit-cards/report?holderPersonId=${A.person}`,
  `/finance/refunds/candidates?creditId=${B.credit}&search=${MARK}`,
  `/finance/refunds/candidates?creditId=${A.credit}`,
  '/finance/accounts',
  '/finance/accounts/totals',
  '/finance/cards',
  '/finance/categories',
  '/finance/categories/flat',
  '/finance/categorization/rules',
  '/finance/contracts',
  '/finance/providers',
  '/finance/recurring',
  '/people',
  '/auth/members',
  '/invites',
  '/profile',
  '/auth/me',
  '/finance/benefit-cards',
  '/finance/investments/portfolios',
  '/finance/investments/assets',
  '/finance/investments/institutions',
  '/finance/imports',
  '/finance/inbox',
  '/finance/inbox/counts',
  '/finance/dashboard/summary',
  '/finance/budgets',
  '/finance/budgets/status',
  '/finance/exchange-rates',
  '/finance/transfers/candidates',
  '/finance/reports/monthly',
  '/finance/reports/balances',
  '/finance/reports/annual',
]) {
  const res = await B.c.get(path);
  if (res.status >= 500) filterLeaks.push(`${path} → ${res.status}`);
  // A search for the marker may echo the term; names always carry a serial number after it.
  if (new RegExp(`${MARK} [a-z]`).test(res.text)) filterLeaks.push(path);
}
check('nenhum filtro ou lista mostra dados do outro household', [], filterLeaks);

// ---------------------------------------------------------------------------
section('5. O household atacado não mudou');
const after = await snapshot();
check(
  'listas e detalhes de A iguais',
  [],
  SNAPSHOT.filter((_, i) => before[i] !== after[i]),
);

// ---------------------------------------------------------------------------
section('6. Administrador da instância');
const instance = await A.c.get('/instance');
check('GET /instance responde', 200, instance.status);
if (instance.status !== 200 || !instance.json.isInstanceAdmin) {
  skip('secções 6 a 10: A não é o administrador da instância (a base não estava vazia)');
} else {
  const aMembership = (await ok(A.c.get('/members'), 'membros')).find((m) => m.isMe).membershipId;
  const adminOnly = [
    ['GET', '/members'],
    ['PATCH', `/members/${aMembership}`, { role: 'VIEWER' }],
    ['POST', `/members/${aMembership}/revoke`, {}],
    ['POST', `/members/${aMembership}/restore`, {}],
    ['POST', `/members/${aMembership}/password-reset`, {}],
    ['GET', '/backup/status'],
    ['GET', '/backup/backups'],
    ['POST', '/backup/backups'],
    ['PUT', '/backup/config'],
    ['GET', '/backup/jobs'],
    ['PATCH', '/instance/registration', { open: false }],
    ['GET', '/invites'],
    ['POST', '/invites', {}],
  ];
  const asOther = [];
  for (const [method, path, body] of adminOnly)
    asOther.push((await B.c.raw(method, path, method === 'GET' ? undefined : (body ?? {}))).status);
  check(
    'outro dono de household: 403 em tudo o que é do administrador',
    adminOnly.map(() => 403),
    asOther,
  );
  const foreignInvite = await A.c.post('/invites', { personId: B.person });
  check(
    'o administrador não convida para uma pessoa de outra casa',
    [404, false],
    [foreignInvite.status, foreignInvite.text.includes('PROPRIOB')],
  );
  const person = (await ok(A.c.post('/people', { displayName: 'Membro Ficticio' }), 'pessoa')).id;
  const invite = await ok(A.c.post('/invites', { personId: person }), 'convite');
  const member = createClient(BASE);
  await ok(
    member.post('/auth/register', {
      email: uniqueEmail('iso-membro'),
      password: PASSWORD,
      displayName: 'Membro Ficticio',
      inviteToken: invite.token,
    }),
    'registo por convite',
  );
  const asMember = [];
  for (const [method, path, body] of adminOnly)
    asMember.push((await member.raw(method, path, method === 'GET' ? undefined : (body ?? {}))).status);
  check(
    'membro convidado: 403 em tudo o que é do administrador',
    adminOnly.map(() => 403),
    asMember,
  );
  check('membro convidado vê a casa (política de visibilidade familiar)', 200, (await member.get(`/finance/accounts/${A.account}`)).status);
  check('membro convidado não vê a outra casa', 404, (await member.get(`/finance/accounts/${B.account}`)).status);

  // -------------------------------------------------------------------------
  section('7. Acesso só de leitura, rota a rota');
  const readerPerson = (await ok(A.c.post('/people', { displayName: 'Leitor Ficticio' }), 'pessoa leitora')).id;
  const readerInvite = await ok(A.c.post('/invites', { personId: readerPerson, role: 'VIEWER' }), 'convite de leitura');
  const reader = createClient(BASE);
  const readerEmail = uniqueEmail('iso-leitor');
  await ok(
    reader.post('/auth/register', {
      email: readerEmail,
      password: PASSWORD,
      displayName: 'Leitor Ficticio',
      inviteToken: readerInvite.token,
    }),
    'registo de leitor',
  );
  check('a API diz que é só de leitura', [true, 'VIEWER'], await reader.get('/auth/me').then((r) => [r.json.readOnly, r.json.role]));

  const state = async () => Promise.all(SNAPSHOT.map(async (p) => (await A.c.get(p)).text));
  const untouched = await state();
  // The same paths as in section 2, now with ids of the reader's OWN household.
  const writes = routes.filter((r) => !r.isPublic && r.method !== 'GET');
  // What a read-only person changes about themselves (@AllowedForReadOnly in the API).
  const OWN_ALLOWED = [
    'PATCH /profile',
    'PUT /profile/avatar',
    'DELETE /profile/avatar',
    'POST /auth/logout',
    'POST /auth/password',
    'POST /auth/sessions/:id/revoke',
  ];
  const notRefused = [];
  for (const r of writes) {
    const key = `${r.method} ${r.path}`;
    if (OWN_ALLOWED.includes(key)) continue;
    const known = BY_PATH[key];
    const path = known ? known[0] : r.path.replace(/:[A-Za-z]+/g, NIL);
    const res = await reader.raw(r.method, path, known?.[1] ?? {}, known?.[2]);
    // 400 would mean the request reached validation, which runs after the guard.
    if (res.status !== 403) notRefused.push(`${key} → ${res.status}`);
  }
  check(`as ${writes.length - OWN_ALLOWED.length} rotas de escrita respondem 403`, [], notRefused);

  const reads = routes.filter((r) => !r.isPublic && r.method === 'GET');
  const broken = [];
  for (const r of reads) {
    const key = `GET ${r.path}`;
    const path =
      BY_PATH[key]?.[0] ??
      (r.path.startsWith('/finance/refunds/candidates')
        ? `/finance/refunds/candidates?creditId=${A.credit}`
        : r.path.replace(/:[A-Za-z]+/g, NIL));
    const res = await reader.get(path);
    if (res.status >= 500) broken.push(`${key} → ${res.status}`);
  }
  check(`as ${reads.length} rotas de leitura não falham`, [], broken);
  check('a leitora vê as contas da casa', 200, (await reader.get(`/finance/accounts/${A.account}`)).status);
  const unchanged = await state();
  check(
    'os dados da casa são os mesmos',
    [],
    SNAPSHOT.filter((_, i) => untouched[i] !== unchanged[i]),
  );

  const profile = (await reader.get('/profile')).json;
  check(
    'muda a sua página inicial',
    200,
    (await reader.patch('/profile', { displayName: profile.user.displayName, preferences: { startPage: '/relatorio' } })).status,
  );
  check('não muda o seu nome nos registos', 403, (await reader.patch('/profile', { displayName: 'Outro Nome' })).status);
  const second = createClient(BASE);
  // Sem sessão válida no login, o 401 de /auth/me passava sem testar nada (L12-09).
  check('a outra sessão inicia sessão', 200, (await second.post('/auth/login', { email: readerEmail, password: PASSWORD })).status);
  check(
    'muda a sua palavra-passe',
    200,
    (await reader.post('/auth/password', { currentPassword: PASSWORD, newPassword: 'dummy-nova-palavra-passe' })).status,
  );
  check(
    'a outra sessão termina, esta continua',
    [401, 200],
    [(await second.get('/auth/me')).status, (await reader.get('/auth/me')).status],
  );

  section('8. Alterar permissões e retirar o acesso');
  const readerMember = (await ok(A.c.get('/members'), 'membros')).find((m) => m.email === readerEmail).membershipId;
  await ok(A.c.patch(`/members/${readerMember}`, { role: 'MEMBER' }), 'promover');
  check('com acesso total já escreve, na mesma sessão', 201, (await reader.post('/people', { displayName: 'Criada Pelo Leitor' })).status);
  await ok(A.c.patch(`/members/${readerMember}`, { role: 'VIEWER' }), 'despromover');
  check('de volta a só leitura', 403, (await reader.post('/people', { displayName: 'Nao Cria' })).status);
  await ok(A.c.post(`/members/${readerMember}/revoke`, { reason: 'ensaio' }), 'retirar acesso');
  check('sessão recusada no pedido seguinte', 401, (await reader.get('/auth/me')).status);
  check(
    'novo login recusado',
    401,
    (await createClient(BASE).post('/auth/login', { email: readerEmail, password: 'dummy-nova-palavra-passe' })).status,
  );
  await ok(A.c.post(`/members/${readerMember}/restore`, {}), 'restaurar');
  check(
    'restaurado: a sessão antiga não renasce, um login novo entra',
    [401, 200],
    [
      (await reader.get('/auth/me')).status,
      (await createClient(BASE).post('/auth/login', { email: readerEmail, password: 'dummy-nova-palavra-passe' })).status,
    ],
  );

  section('9. Recuperação de palavra-passe');
  const link = await ok(A.c.post(`/members/${readerMember}/password-reset`, {}), 'ligação');
  const public_ = createClient(BASE);
  check(
    'ligação errada = 404',
    404,
    (await public_.post('/auth/password-reset', { token: 'x'.repeat(43), newPassword: 'dummy-palavra-passe-recuperada' })).status,
  );
  check('palavra-passe curta = 400', 400, (await public_.post('/auth/password-reset', { token: link.token, newPassword: 'curta' })).status);
  const uses = await Promise.all(
    [1, 2, 3, 4, 5].map(() =>
      createClient(BASE).post('/auth/password-reset', { token: link.token, newPassword: 'dummy-palavra-passe-recuperada' }),
    ),
  );
  check('cinco usos em simultâneo: um só vale', 1, uses.filter((r) => r.status === 200).length);
  check(
    'entra com a nova',
    200,
    (await createClient(BASE).post('/auth/login', { email: readerEmail, password: 'dummy-palavra-passe-recuperada' })).status,
  );

  // Last: it blocks this machine's address for ten minutes.
  section('10. Limite de 30 falhas por endereço, em rajada (a falsificação de cabeçalhos testa-se através do nginx)');
  const burst = (
    await Promise.all(
      Array.from({ length: 80 }, (_, i) =>
        createClient(BASE).post('/auth/login', { email: `alvo-${i}@exemplo.local`, password: 'dummy-errada-errada' }),
      ),
    )
  ).map((r) => r.status);
  const evaluated = burst.filter((x) => x === 401).length;
  check(
    '80 emails em simultâneo: no máximo 30 avaliados, o resto 429',
    [true, 80],
    [evaluated <= 30 && evaluated > 0, burst.filter((x) => x === 401 || x === 429).length],
  );
  check(
    'o endereço fica bloqueado mesmo para a conta certa',
    429,
    (await createClient(BASE).post('/auth/login', { email: readerEmail, password: 'dummy-palavra-passe-recuperada' })).status,
  );
  check('quem já tem sessão continua a trabalhar', 200, (await A.c.get('/finance/accounts')).status);
}

done();
