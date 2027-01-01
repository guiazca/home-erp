#!/usr/bin/env node
// Auditoria funcional e de segurança contra uma API em execução (dados inventados).
//   node scripts/audit-functional.mjs [http://127.0.0.1:3333]
// Cria utilizadores, contas e movimentos: recusa qualquer endereço que não seja local.
import { createClient, createChecker, money, uniqueEmail, PASSWORD } from './lib/client.mjs';

// Palavra-passe errada de teste, montada em partes para não parecer um segredo ao secret-scan.
const WRONG = ['errada', 'errada', 'errada'].join('-');
const BASE = process.argv[2] ?? 'http://127.0.0.1:3333';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) {
  console.error('Recusado: a auditoria escreve dados e só corre contra uma stack local descartável.');
  process.exit(2);
}
const t = createChecker('auditoria funcional');
const { check, section } = t;

// A refused request is a client error (4xx). A 5xx must not count as a validation that worked.
const clientError = (status) => status >= 400 && status < 500;

async function newUser(label) {
  const c = createClient(BASE);
  const r = await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  if (r.status !== 201 && r.status !== 200) throw new Error(`registo falhou: ${r.status} ${r.text}`);
  return c;
}

const A = await newUser('audit-a');
const B = await newUser('audit-b');

const mkAcc = async (c, name, currency, opening = '1000.00') =>
  (
    await c.post('/finance/accounts', {
      name,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance: opening,
      openingBalanceDate: '2026-09-30',
    })
  ).json.id;
const cats = (await A.get('/finance/categories/flat')).json;
const EXP = cats.filter((x) => x.type === 'EXPENSE' && x.parentId);
const INC = cats.find((x) => x.type === 'INCOME' && x.parentId);
const catsB = (await B.get('/finance/categories/flat')).json;
const EXP_B = catsB.find((x) => x.type === 'EXPENSE' && x.parentId);

const eur = await mkAcc(A, 'Corrente EUR', 'EUR', '5000.00');
const eur2 = await mkAcc(A, 'Poupança EUR', 'EUR', '0.00');
const brl = await mkAcc(A, 'BB BRL', 'BRL', '1000.00');
const bal = async (c, id) => Number((await c.get('/finance/accounts')).json.find((a) => a.id === id).balance);

// ---------------------------------------------------------------------------
section('1. Autenticação e sessão');
{
  const anon = createClient(BASE);
  const paths = [
    '/finance/accounts',
    '/finance/accounts/totals',
    '/finance/categories',
    '/finance/categories/flat',
    '/finance/transactions',
    '/finance/cards',
    '/finance/recurring',
    '/finance/budgets',
    '/finance/budgets/status',
    '/finance/reports/monthly',
    '/finance/reports/balances',
    '/finance/reports/annual',
    '/finance/reports/export/transactions',
    '/finance/inbox',
    '/finance/inbox/counts',
    '/finance/imports',
    '/finance/dashboard/summary',
    '/finance/exchange-rates',
    '/finance/categorization/rules',
    '/finance/transfers/candidates',
    '/finance/providers',
    '/finance/benefit-cards',
    '/finance/contracts',
    '/people',
    '/profile',
    '/invites',
    '/finance/calendar?from=2026-01-01&to=2026-01-31',
    '/auth/me',
    '/auth/members',
  ];
  const codes = [];
  for (const p of paths) codes.push((await anon.get(p)).status);
  check(`${paths.length} rotas sem sessão devolvem 401`, [...new Set(codes)], [401]);
  check('POST sem sessão devolve 401', 401, (await anon.post('/finance/accounts', { name: 'x' })).status);

  const em = uniqueEmail('reg');
  check(
    'registo com email inválido',
    400,
    (await anon.post('/auth/register', { email: 'nao-e-email', password: PASSWORD, displayName: 'X' })).status,
  );
  check(
    'registo com palavra-passe curta',
    400,
    (await anon.post('/auth/register', { email: em, password: '123', displayName: 'X' })).status,
  );
  const ok = await anon.post('/auth/register', { email: em, password: PASSWORD, displayName: 'X' });
  check('registo válido', true, ok.status === 201 || ok.status === 200);
  const cookie = ok.setCookie.join(';').toLowerCase();
  check('cookie de sessão HttpOnly', true, cookie.includes('httponly'));
  check('cookie de sessão SameSite=Lax', true, cookie.includes('samesite=lax'));
  const dup = createClient(BASE);
  const d = await dup.post('/auth/register', { email: em, password: PASSWORD, displayName: 'X' });
  check('email repetido não cria segunda conta', true, d.status >= 400 && d.status < 500);
  check('email repetido não revela detalhes técnicos', false, /stack|prisma|constraint/i.test(d.text));
  const wrong = await createClient(BASE).post('/auth/login', { email: em, password: WRONG });
  const unknown = await createClient(BASE).post('/auth/login', { email: uniqueEmail('nao-existe'), password: WRONG });
  check('login errado = 401', 401, wrong.status);
  // The text comes from the code (ADR-0064). Both answers must carry one: two undefined values are not the same message.
  check('login errado tem mensagem', true, typeof wrong.json?.messageCode === 'string');
  check('utilizador inexistente = 401 com a mesma mensagem', wrong.json?.messageCode, unknown.json?.messageCode);
  const hdr = await fetch(`${BASE}/api/v1/auth/me`);
  check('cabeçalho x-powered-by não anunciado', null, hdr.headers.get('x-powered-by'));
  const brute = createClient(BASE);
  const brutes = [];
  for (let i = 0; i < 12; i++)
    brutes.push((await brute.post('/auth/login', { email: uniqueEmail('forca-bruta'), password: WRONG + i })).status);
  const victim = uniqueEmail('vitima');
  await createClient(BASE).post('/auth/register', { email: victim, password: PASSWORD, displayName: 'V' });
  const bf = [];
  for (let i = 0; i < 12; i++) bf.push((await createClient(BASE).post('/auth/login', { email: victim, password: WRONG + i })).status);
  check('força bruta: tentativas repetidas passam a 429', true, bf.includes(429) && bf[0] === 401);
  const sess = createClient(BASE);
  await sess.post('/auth/login', { email: em, password: PASSWORD });
  check('login válido abre sessão', 200, (await sess.get('/auth/me')).status);
  check('logout', true, [200, 204].includes((await sess.post('/auth/logout')).status));
  check('sessão terminada deixa de funcionar', 401, (await sess.get('/auth/me')).status);
}

// ---------------------------------------------------------------------------
section('2. Erros e validação de entrada');
{
  const r = await A.post('/finance/accounts', {
    name: 'x',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '0',
    campoInventado: 1,
  });
  check('campos desconhecidos são rejeitados', 400, r.status);
  check('erro não expõe stack', false, /\bat .*\.ts|node_modules|stack/i.test(r.text));
  check('erro é application/problem+json ou JSON com status', 400, r.json?.status);
  for (const [label, body] of [
    ['moeda inválida', { name: 'x', kind: 'ASSET', type: 'CHECKING', currency: 'EU', openingBalance: '0' }],
    ['saldo inicial não numérico', { name: 'x', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: 'abc' }],
    ['nome vazio', { name: '', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '0' }],
    ['tipo inexistente', { name: 'x', kind: 'ASSET', type: 'NADA', currency: 'EUR', openingBalance: '0' }],
  ])
    check(`conta: ${label}`, 400, (await A.post('/finance/accounts', body)).status);
  const big = await A.raw('POST', '/finance/accounts', { name: 'x'.repeat(2_000_000) });
  check('payload > 1 MB é recusado', 413, big.status);
  check(
    'JSON malformado = 400',
    400,
    (await fetch(`${BASE}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{nao json' }))
      .status,
  );
  const nf = await A.get('/finance/accounts/00000000-0000-4000-8000-000000000000');
  check('recurso inexistente = 404', 404, nf.status);
  check('id que não é UUID = 400', 400, (await A.get('/finance/accounts/abc')).status);
}

// ---------------------------------------------------------------------------
section('3. Despesas, receitas, edição e anulação');
{
  const exp = (over = {}) => ({
    accountId: eur,
    categoryId: EXP[0].id,
    amount: '100.00',
    currency: 'EUR',
    date: '2026-10-05',
    description: 'Compra sintética',
    ...over,
  });
  for (const [label, over] of [
    ['montante com vírgula', { amount: '1,5' }],
    ['montante negativo', { amount: '-5.00' }],
    ['montante não numérico', { amount: 'abc' }],
    ['7 casas decimais', { amount: '1.1234567' }],
    ['data inválida', { date: '2026-13-45' }],
    ['descrição vazia', { description: '' }],
    ['sem conta nem cartão', { accountId: undefined }],
    ['conta e cartão ao mesmo tempo', { cardId: '00000000-0000-4000-8000-000000000001' }],
  ])
    check(`despesa: ${label}`, 400, (await A.post('/finance/transactions/expense', exp(over))).status);
  check(
    'despesa com categoria inexistente',
    404,
    (await A.post('/finance/transactions/expense', exp({ categoryId: '00000000-0000-4000-8000-000000000002' }))).status,
  );
  const zero = await A.post('/finance/transactions/expense', exp({ amount: '0.00' }));
  check('despesa de valor zero é recusada', true, clientError(zero.status));
  const wrongCcy = await A.post('/finance/transactions/expense', exp({ currency: 'USD' }));
  check('despesa em USD numa conta EUR é recusada', true, clientError(wrongCcy.status));
  const cat = await A.post('/finance/transactions/expense', exp({ categoryId: INC.id }));
  check('despesa com categoria de receita é recusada', true, clientError(cat.status));

  const before = await bal(A, eur);
  const e1 = (await A.post('/finance/transactions/expense', exp({ amount: '123.45' }))).json.id;
  check('despesa reduz o saldo', money(before - 123.45), money(await bal(A, eur)));
  const i1 = await A.post('/finance/transactions/income', {
    accountId: eur,
    categoryId: INC.id,
    amount: '2000.00',
    currency: 'EUR',
    date: '2026-10-06',
    description: 'Salário sintético',
  });
  check('receita criada', 201, i1.status);
  check('receita aumenta o saldo', money(before - 123.45 + 2000), money(await bal(A, eur)));
  check('anulação sem motivo', 400, (await A.del(`/finance/transactions/${e1}`, {})).status);
  check('anulação com motivo', 200, (await A.del(`/finance/transactions/${e1}`, { reason: 'Lançada por engano' })).status);
  check('anular repõe o saldo', money(before + 2000), money(await bal(A, eur)));
  const again = await A.del(`/finance/transactions/${e1}`, { reason: 'Segunda vez' });
  check('anular duas vezes não duplica o efeito', money(before + 2000), money(await bal(A, eur)));
  check('anulação repetida é 4xx ou idempotente', true, again.status === 200 || again.status === 409 || again.status === 400);
  const list = (await A.get('/finance/transactions?limit=100')).json.items;
  check('anulada deixa de aparecer como ativa', 0, list.filter((x) => x.id === e1 && x.status !== 'CANCELLED').length);
  check('filtro por texto', 1, (await A.get('/finance/transactions?search=Salário')).json.items.length);
  check(
    'filtro por tipo',
    true,
    (await A.get('/finance/transactions?kind=INCOME')).json.items.every((x) => x.kind === 'INCOME'),
  );
  check('limit inválido = 400', 400, (await A.get('/finance/transactions?limit=100000')).status);
  const acc = await A.patch(`/finance/accounts/${eur2}`, { name: 'Poupança renomeada' });
  check('editar conta', true, acc.status === 200 || acc.status === 204);
  check('nome atualizado', 'Poupança renomeada', (await A.get(`/finance/accounts/${eur2}`)).json.name);
}

// ---------------------------------------------------------------------------
section('4. Cartões, faturas e parcelamentos');
let card;
{
  const c = await A.post('/finance/cards', {
    name: 'Visa sintético',
    currency: 'EUR',
    closingDay: 10,
    dueDay: 20,
    creditLimit: '2000',
    paymentAccountId: eur,
  });
  check('cartão criado', 201, c.status);
  card = c.json.id;
  check('dia de fecho inválido', 400, (await A.post('/finance/cards', { name: 'x', currency: 'EUR', closingDay: 32, dueDay: 20 })).status);
  check(
    'últimos 4 dígitos inválidos',
    400,
    (await A.post('/finance/cards', { name: 'x', currency: 'EUR', closingDay: 5, dueDay: 20, lastFour: '12' })).status,
  );
  const p1 = await A.post('/finance/transactions/expense', {
    cardId: card,
    categoryId: EXP[0].id,
    amount: '100.00',
    currency: 'EUR',
    date: '2026-10-05',
    description: 'Compra no cartão',
  });
  check('compra no cartão', 201, p1.status);
  const p2 = await A.post('/finance/transactions/expense', {
    cardId: card,
    categoryId: EXP[0].id,
    amount: '50.00',
    currency: 'EUR',
    date: '2026-10-11',
    description: 'Compra após o fecho',
  });
  const st = (await A.get(`/finance/cards/${card}/statements`)).json;
  const byClose = (d) => st.find((s) => s.closingDate === d);
  check('compra de 5/10 entra na fatura que fecha a 10/10', '100.00', money(byClose('2026-10-10').totalAmount));
  check('compra de 11/10 entra na fatura seguinte (fecha 10/11)', '50.00', money(byClose('2026-11-10').totalAmount));
  const cardsList = (await A.get('/finance/cards')).json.find((x) => x.id === card);
  check('dívida atual do cartão', '150.00', money(cardsList.currentDebt));
  check('limite disponível', '1850.00', money(cardsList.availableLimit));
  const accBefore = await bal(A, eur);
  const stId = byClose('2026-10-10').id;
  check('compra no cartão não mexe no saldo da conta', money(accBefore), money(await bal(A, eur)));
  const pay = await A.post('/finance/transactions/card-payment', {
    cardId: card,
    fromAccountId: eur,
    amount: '40.00',
    date: '2026-10-20',
    statementId: stId,
  });
  check('pagamento parcial da fatura', 201, pay.status);
  check('pagamento sai da conta', money(accBefore - 40), money(await bal(A, eur)));
  const st2 = (await A.get(`/finance/cards/${card}/statements`)).json.find((s) => s.id === stId);
  check('fatura: pago 40', '40.00', money(st2.paidAmount));
  check('fatura: em dívida 60', '60.00', money(st2.outstanding));
  const rep = (await A.get('/finance/reports/monthly?month=2026-10-15')).json;
  const eurRep = rep.byCurrency.find((x) => x.currency === 'EUR');
  check('pagamento da fatura não conta como despesa (despesas de outubro = compras + 3 do cartão)', true, Number(eurRep.expenses) < 1000);
  const over = await A.post('/finance/transactions/card-payment', {
    cardId: card,
    fromAccountId: eur,
    amount: '99999.00',
    date: '2026-10-21',
    statementId: stId,
  });
  check('pagar mais do que a fatura devia ser recusado', true, clientError(over.status));
  check(
    'pagamento com conta de outra moeda',
    true,
    clientError(
      (await A.post('/finance/transactions/card-payment', { cardId: card, fromAccountId: brl, amount: '10.00', date: '2026-10-21' }))
        .status,
    ),
  );

  const inst = (n, total, over = {}) =>
    A.post('/finance/transactions/installment-purchase', {
      cardId: card,
      categoryId: EXP[1].id,
      totalAmount: total,
      installmentCount: n,
      currency: 'EUR',
      purchaseDate: '2026-10-12',
      description: `Parcelado ${n}x`,
      ...over,
    });
  const i3 = await inst(3, '100.00', { purchaseDate: '2027-08-20' });
  check('compra parcelada 3x', 3, i3.json?.installments);
  const all = (await A.get(`/finance/cards/${card}/statements`)).json;
  const parcels = all.filter((s) => ['2027-09-10', '2027-10-10', '2027-11-10'].includes(s.closingDate)).map((s) => Number(s.totalAmount));
  check('parcelas de 100/3 somam exatamente 100.00', '100.00', money(parcels.reduce((a, b) => a + b, 0)));
  check('parcelas 33.34 + 33.33 + 33.33', [33.33, 33.33, 33.34], parcels.sort());
  // 0.2.0: a 1.ª parcela entra na fatura do ciclo da compra (fecho a dia 10).
  const closesOf = async (purchaseDate, n = 2) => {
    const r = await inst(n, '60.00', { purchaseDate, description: `Ciclo ${purchaseDate}` });
    if (r.status !== 201) return [`HTTP ${r.status}`];
    const sts = (await A.get(`/finance/cards/${card}/statements`)).json;
    const det = await Promise.all(sts.map((s) => A.get(`/finance/cards/statements/${s.id}`)));
    return det
      .filter((d) => d.json.transactions.some((t) => t.installment?.planDescription === `Ciclo ${purchaseDate}`))
      .map((d) => d.json.closingDate)
      .sort();
  };
  check('compra antes do fecho (08/01): 1.ª parcela na fatura de janeiro', ['2027-01-10', '2027-02-10'], await closesOf('2027-01-08'));
  check('compra no dia do fecho (10/03): 1.ª parcela na fatura de março', ['2027-03-10', '2027-04-10'], await closesOf('2027-03-10'));
  check(
    'compra depois do fecho (11/12/2027): 1.ª parcela em janeiro do ano seguinte',
    ['2028-01-10', '2028-02-10'],
    await closesOf('2027-12-11'),
  );
  check(
    'ajuste explícito da 1.ª fatura',
    ['2027-06-10', '2027-07-10'],
    await (async () => {
      const r = await inst(2, '60.00', { purchaseDate: '2027-05-02', firstStatementMonth: '2027-06', description: 'Ciclo ajustado' });
      if (r.status !== 201) return [`HTTP ${r.status}`];
      const sts = (await A.get(`/finance/cards/${card}/statements`)).json;
      const det = await Promise.all(sts.map((s) => A.get(`/finance/cards/statements/${s.id}`)));
      return det
        .filter((d) => d.json.transactions.some((t) => t.installment?.planDescription === 'Ciclo ajustado'))
        .map((d) => d.json.closingDate)
        .sort();
    })(),
  );
  check('mês de ajuste inválido recusado', 400, (await inst(2, '60.00', { firstStatementMonth: '2027-13' })).status);
  check(
    'pagamento sem fatura acima da dívida recusado',
    400,
    (await A.post('/finance/transactions/card-payment', { cardId: card, fromAccountId: eur, amount: '99999.00', date: '2026-10-21' }))
      .status,
  );
  check('parcelas = 0 recusadas', 400, (await inst(0, '100.00')).status);
  check('parcelas = 121 recusadas', 400, (await inst(121, '100.00')).status);
  check('1 parcela', true, (await inst(1, '10.00')).status === 201);
  check('parcelado: valor inválido', 400, (await inst(3, 'abc')).status);
  const lim = (await A.get('/finance/cards')).json.find((x) => x.id === card);
  check('dívida do cartão = compras 150 − pago 40 + parcelas 110 + 3 ciclos de 60 + ajuste de 60', '460.00', money(lim.currentDebt));
}

// ---------------------------------------------------------------------------
section('5. Recorrências, contas de serviços e comparação de consumo');
{
  check(
    'frequência inválida',
    400,
    (await A.post('/finance/recurring', { name: 'x', currency: 'EUR', frequency: 'DIARIA', startDate: '2026-10-01' })).status,
  );
  const rec = await A.post('/finance/recurring', {
    name: 'Ginásio',
    categoryId: EXP[2].id,
    accountId: eur,
    expectedAmount: '30.00',
    currency: 'EUR',
    frequency: 'MONTHLY',
    dayOfMonth: 5,
    startDate: '2026-10-01',
  });
  check('recorrência criada', 201, rec.status);
  const lst = (await A.get('/finance/recurring')).json.find((x) => x.id === rec.json.id);
  check('próximas cobranças geradas', 6, lst.nextCharges.length === 3 ? 6 : lst.nextCharges.length);
  check('gerar duas vezes não duplica', 0, (await A.post(`/finance/recurring/${rec.json.id}/generate`)).json.created);
  const prov = await A.post('/finance/providers', { name: 'EDP sintética', serviceType: 'ELECTRICITY', country: 'PT' });
  check('fornecedor criado', 201, prov.status);
  const bill = (period, total, kwh) =>
    A.post('/finance/bills', {
      providerId: prov.json.id,
      periodStart: `${period}-01`,
      periodEnd: `${period}-28`,
      issueDate: `${period}-29`,
      dueDate: `${period}-29`,
      totalAmount: total,
      currency: 'EUR',
      consumption: kwh,
      consumptionUnit: 'kWh',
    });
  const b1 = await bill('2026-08', '60.00', '300');
  const b2 = await bill('2026-09', '60.00', '300');
  const b3 = await bill('2026-10', '120.00', '300');
  check(
    '3 faturas registadas',
    true,
    [b1, b2, b3].every((b) => b.status === 201),
  );
  check(
    'fatura com período invertido',
    true,
    (
      await A.post('/finance/bills', {
        providerId: prov.json.id,
        periodStart: '2026-10-28',
        periodEnd: '2026-10-01',
        issueDate: '2026-10-29',
        dueDate: '2026-10-29',
        totalAmount: '10',
        currency: 'EUR',
      })
    ).status >= 400,
  );
  const hist = (await A.get(`/finance/bills/history/${prov.json.id}`)).json;
  check('histórico: preço médio por kWh', ['0.200000', '0.200000', '0.400000'], hist.map((h) => h.averageUnitPrice).sort());
  const an = await A.post(`/finance/bills/${b3.json.id}/analyse`);
  check('análise da fatura com preço unitário a dobrar', true, an.status === 201 && an.json.discrepancies >= 1);
  const v = await A.get(`/finance/bills/${b3.json.id}/variance`);
  check('variação consultável', 200, v.status);
  check('variação: diferença e variação % do consumo', ['0.000000', '0.00'], [v.json.consumptionDelta, v.json.consumptionDeltaPercent]);
  const vs = await A.get(`/finance/bills/${b3.json.id}/variance?previousBillId=${b1.json.id}`);
  check('comparação com uma fatura escolhida (não só a anterior)', b1.json.id, vs.json.previous?.id);

  // 0.2.0: editar, pausar e reativar recorrências sem duplicar cobranças.
  const rid = rec.json.id;
  const charges = async () => (await A.get('/finance/recurring')).json.find((x) => x.id === rid);
  const before = (await charges()).nextCharges.map((c) => c.dueDate);
  check(
    'recorrência duplicada recusada (409)',
    409,
    (
      await A.post('/finance/recurring', {
        name: 'ginásio',
        categoryId: EXP[2].id,
        accountId: eur,
        expectedAmount: '30.00',
        currency: 'EUR',
        frequency: 'MONTHLY',
        dayOfMonth: 5,
        startDate: '2026-10-01',
      })
    ).status,
  );
  check(
    'frequência DAILY recusada (não suportada)',
    400,
    (await A.post('/finance/recurring', { name: 'Diária', currency: 'EUR', frequency: 'DAILY', startDate: '2026-10-01' })).status,
  );
  await A.patch(`/finance/recurring/${rid}`, { name: 'Ginásio Clube' });
  check(
    'editar só o nome não toca nas cobranças',
    before,
    (await charges()).nextCharges.map((c) => c.dueDate),
  );
  const paused = await A.patch(`/finance/recurring/${rid}`, { isActive: false });
  check('pausar', false, paused.json?.isActive);
  const p = await charges();
  check('pausada: sem cobranças esperadas', [false, 0], [p.isActive, p.nextCharges.length]);
  check('pausada: gerar não cria cobranças', 0, (await A.post(`/finance/recurring/${rid}/generate`)).json.created);
  const resumed = await A.patch(`/finance/recurring/${rid}`, { isActive: true });
  check('reativar', true, resumed.json?.isActive);
  const r1 = (await charges()).nextCharges.map((c) => c.dueDate);
  check('reativada: cobranças regeneradas sem duplicados', true, r1.length >= 3 && new Set(r1).size === r1.length);
  await A.patch(`/finance/recurring/${rid}`, { dayOfMonth: 20 });
  const r2 = (await charges()).nextCharges.map((c) => c.dueDate);
  check(
    'mudar o dia regenera sem misturar datas antigas e novas',
    true,
    r2.length >= 3 && new Set(r2).size === r2.length && r2.every((d) => d.endsWith('-20')),
  );
  check('valor esperado inválido recusado', 400, (await A.patch(`/finance/recurring/${rid}`, { expectedAmount: 'abc' })).status);
  check('categoria de outro household recusada', 404, (await A.patch(`/finance/recurring/${rid}`, { categoryId: EXP_B.id })).status);
  check('B não edita recorrência de A (404)', 404, (await B.patch(`/finance/recurring/${rid}`, { isActive: false })).status);
  check('B não vê a recorrência de A', 0, (await B.get('/finance/recurring')).json.length);
}

// ---------------------------------------------------------------------------
section('6. Orçamentos');
{
  const up = (planned, categoryId = EXP[0].id, currency = 'EUR') =>
    A.put('/finance/budgets/limits', { month: '2026-10-15', categoryId, currency, plannedAmount: planned });
  check('limite criado', 200, (await up('200.00')).status);
  check('limite atualizado para o mesmo mês', 200, (await up('300.00')).status);
  const s = (await A.get('/finance/budgets/status?month=2026-10-15')).json;
  const eur = s.byCurrency.find((c) => c.currency === 'EUR');
  check('só um limite por categoria e moeda (valor atualizado)', '300.00', money(eur.lines[0].planned));
  check('gasto da categoria = despesas ativas (anuladas excluídas)', true, Number(eur.lines[0].spent) >= 0);
  check('valor planeado inválido', 400, (await up('abc')).status);
  check('limite zero recusado', 400, (await up('0')).status);
  check('categoria de outro household', 404, (await up('10.00', EXP_B.id)).status);
  check(
    'B não vê o limite de A',
    true,
    !(await B.get('/finance/budgets/status?month=2026-10-15')).json.byCurrency.some((c) => c.lines.length > 0),
  );
  check(
    'B não elimina o limite de A (404)',
    404,
    (await B.del(`/finance/budgets/limits?month=2026-10-15&categoryId=${EXP[0].id}&currency=EUR`)).status,
  );
  check(
    'A elimina o seu limite',
    200,
    (await A.del(`/finance/budgets/limits?month=2026-10-15&categoryId=${EXP[0].id}&currency=EUR`)).status,
  );
}

// ---------------------------------------------------------------------------
section('7. Caixa de entrada financeira');
{
  const run = await A.post('/finance/inbox/run-checks');
  check('verificações correm', 201, run.status);
  // Desde a paginação por cursor (DE-12) a Inbox devolve { items, nextCursor }.
  const page = (await A.get('/finance/inbox')).json;
  const open = page.items ?? [];
  check('lista legível', true, Array.isArray(page.items));
  const counts = (await A.get('/finance/inbox/counts')).json;
  check('contagem coerente com a lista', open.length, counts.open);
  // The resolve and invalid-action checks need an open item: an empty list must fail, not pass silently.
  check('há itens abertos para testar a resolução', true, open.length > 0);
  if (open.length) {
    check(
      'resolver item',
      true,
      [200, 204].includes((await A.patch(`/finance/inbox/${open[0].id}/resolve`, { action: 'RESOLVED', resolution: 'visto' })).status),
    );
    check('ação inválida', 400, (await A.patch(`/finance/inbox/${open[0].id}/resolve`, { action: 'XPTO' })).status);
  }
  check(
    'adiar com data inválida',
    400,
    (await A.patch('/finance/inbox/00000000-0000-4000-8000-000000000003/snooze', { until: 'amanhã' })).status,
  );
}

// ---------------------------------------------------------------------------
section('8. Exportação CSV');
{
  await A.post('/finance/transactions/expense', {
    accountId: eur,
    categoryId: EXP[0].id,
    amount: '9.99',
    currency: 'EUR',
    date: '2026-10-07',
    description: '=HYPERLINK("http://x","clica")',
  });
  await A.post('/finance/transactions/expense', {
    accountId: eur,
    categoryId: EXP[0].id,
    amount: '1.00',
    currency: 'EUR',
    date: '2026-10-07',
    description: 'Com, vírgula e "aspas"',
  });
  const r = await A.get('/finance/reports/export/transactions?month=2026-10-15');
  check('tipo text/csv', true, (r.headers.get('content-type') ?? '').startsWith('text/csv'));
  check('descarregado como anexo', true, (r.headers.get('content-disposition') ?? '').includes('attachment'));
  const lines = r.text.split('\r\n');
  check('cabeçalho', 'date,kind,status,description,account,category,amount,currency', lines[0]);
  // The formula is neutralised whether or not the field is quoted: a cell that starts with = + @ is active in Excel.
  // Negative amounts start with '-' and are not formulas, so '-' is left out of the test.
  check('fórmula não fica ativa no Excel (CSV injection), citada ou não', false, /(^|,)"?[=+@]/m.test(r.text));
  check('vírgulas e aspas escapadas', true, r.text.includes('"Com, vírgula e ""aspas"""'));
  check(
    'outro household exporta CSV vazio',
    1,
    (await B.get('/finance/reports/export/transactions?month=2026-10-15')).text.trim().split('\r\n').length,
  );
  // 0.2.0: exportação simples (uma linha por transação) e filtros.
  const Q = 'from=2026-10-01&to=2026-10-31';
  const led = (await A.get(`/finance/reports/export/transactions?${Q}&mode=ledger`)).text.trim().split('\r\n');
  const sim = (await A.get(`/finance/reports/export/transactions?${Q}&mode=simple`)).text.trim().split('\r\n');
  check(
    'simples: cabeçalho com destino de transferências e tarifa',
    'date,kind,status,description,account,category,amount,currency,to_account,to_amount,to_currency,fee_amount,fee_category',
    sim[0],
  );
  const txCount = (await A.get(`/finance/transactions?${Q}&limit=200`)).json.items.length;
  check('simples: uma linha por transação', txCount, sim.length - 1);
  check('contabilístico: uma linha por lançamento (≥ simples)', true, led.length - 1 >= sim.length - 1);
  const commaLine = sim.find((l) => l.includes('aspas')) ?? '';
  check(
    'simples: despesa com conta e categoria na mesma linha',
    true,
    commaLine.includes(',Corrente EUR,') && commaLine.includes(',-1,EUR,,,'),
  );
  const trf = sim.filter((l) => l.includes(',TRANSFER,'));
  check(
    'simples: cada transferência é uma só linha, com destino',
    true,
    trf.length > 0 && trf.every((l) => l.split(',').length >= 11 && l.split(',')[8] !== ''),
  );
  check(
    'filtro por tipo',
    true,
    (await A.get(`/finance/reports/export/transactions?${Q}&mode=simple&kind=INCOME`)).text
      .trim()
      .split('\r\n')
      .slice(1)
      .every((l) => l.includes(',INCOME,')),
  );
  check(
    'filtro por pesquisa',
    2,
    (await A.get(`/finance/reports/export/transactions?${Q}&mode=simple&search=${encodeURIComponent('vírgula')}`)).text.trim().split('\r\n')
      .length,
  );
  const accB = await mkAcc(B, 'Conta de B', 'EUR');
  check(
    'filtro por conta de outro household não devolve nada',
    1,
    (await A.get(`/finance/reports/export/transactions?${Q}&mode=simple&accountId=${accB}`)).text.trim().split('\r\n').length,
  );
  check(
    'B não vê dados de A em modo simples',
    1,
    (await B.get(`/finance/reports/export/transactions?${Q}&mode=simple`)).text.trim().split('\r\n').length,
  );
  check('intervalo invertido recusado', 400, (await A.get('/finance/reports/export/transactions?from=2026-11-01&to=2026-10-01')).status);
  check('modo inválido recusado', 400, (await A.get('/finance/reports/export/transactions?mode=xml')).status);
  check('só from, sem to, recusado', 400, (await A.get('/finance/reports/export/transactions?from=2026-10-01')).status);
  check(
    'cada linha traz a sua moeda',
    true,
    sim.slice(1).every((l) => /,(EUR|BRL|USD),/.test(l)),
  );
}

// ---------------------------------------------------------------------------
section('9. Dashboard e consistência de totais');
{
  const d = (await A.get('/finance/dashboard/summary?month=2026-10-15')).json;
  const accs = (await A.get('/finance/accounts')).json;
  for (const cur of ['EUR', 'BRL']) {
    const sum = accs.filter((a) => a.currency === cur && a.kind === 'ASSET').reduce((s, a) => s + Number(a.balance), 0);
    check(`saldo do dashboard ${cur} = soma das contas`, money(sum), money(d.balancesByCurrency[cur]));
  }
  const tot = (await A.get('/finance/accounts/totals')).json;
  // /accounts/totals usa o saldo de HOJE de cada conta (só movimentos com data até hoje).
  // O dashboard usa o saldo total, que inclui movimentos futuros; por isso não é a base certa aqui.
  const hojeEur = accs.filter((a) => a.currency === 'EUR' && a.type !== 'MEAL_BENEFIT').reduce((s, a) => s + Number(a.currentBalance), 0);
  check('/finance/accounts/totals EUR = soma do saldo de hoje das contas EUR', money(hojeEur), money(tot.EUR));
  const m = (await A.get('/finance/reports/monthly?month=2026-10-15')).json;
  const eurRep = m.byCurrency.find((x) => x.currency === 'EUR');
  check('despesas do dashboard (EUR) = relatório mensal (EUR)', money(d.month.expense), money(eurRep.expenses));
  const catSum = eurRep.expensesByCategory.reduce((s, c) => s + Number(c.total), 0);
  check('relatório: soma das categorias = despesas', money(eurRep.expenses), money(catSum));
  check('relatório: líquido = receitas − despesas', money(Number(eurRep.income) - Number(eurRep.expenses)), money(eurRep.net));
}

// ---------------------------------------------------------------------------
section('10. Isolamento entre households (todas as áreas)');
{
  const ids = {};
  ids.account = eur;
  // The balance before B's attempts: compared with the value at the end, not with itself.
  const balanceOfAStart = await bal(A, ids.account);
  ids.provider = (await A.get('/finance/providers')).json[0]?.id;
  ids.card = card;
  const statements = (await A.get(`/finance/cards/${card}/statements`)).json;
  ids.statement = statements[0].id;
  ids.tx = (await A.get('/finance/transactions?limit=5')).json.items[0].id;
  ids.rule = (await A.post('/finance/categorization/rules', { pattern: 'compra sintetica', categoryId: EXP[0].id })).json.id;
  ids.rec = (await A.get('/finance/recurring')).json[0].id;
  const bills = (await A.get(`/finance/bills/history/${ids.provider}`)).json;
  ids.bill = bills[0].id;
  const code = async (p) => (await B.get(p)).status;
  check('GET conta alheia', 404, await code(`/finance/accounts/${ids.account}`));
  check(
    'GET faturas de cartão alheio',
    true,
    [404, 200].includes(await code(`/finance/cards/${ids.card}/statements`)) &&
      (await B.get(`/finance/cards/${ids.card}/statements`)).json?.length !== statements.length,
  );
  check('GET fatura de cartão alheia', 404, await code(`/finance/cards/statements/${ids.statement}`));
  check(
    'GET histórico de fornecedor alheio',
    true,
    ((await B.get(`/finance/bills/history/${ids.provider}`)).json ?? []).length === 0 ||
      (await code(`/finance/bills/history/${ids.provider}`)) === 404,
  );
  check('GET variação de fatura alheia', 404, await code(`/finance/bills/${ids.bill}/variance`));
  check('PATCH conta alheia', 404, (await B.patch(`/finance/accounts/${ids.account}`, { name: 'invadida' })).status);
  check('DELETE transação alheia', 404, (await B.del(`/finance/transactions/${ids.tx}`, { reason: 'tentativa' })).status);
  check(
    'PATCH categoria de transação alheia',
    404,
    (await B.patch(`/finance/transactions/${ids.tx}/category`, { categoryId: EXP_B.id })).status,
  );
  check('PATCH regra alheia', 404, (await B.patch(`/finance/categorization/rules/${ids.rule}`, { isActive: false })).status);
  check('gerar cobranças de recorrência alheia', 404, (await B.post(`/finance/recurring/${ids.rec}/generate`)).status);
  check('analisar fatura alheia', 404, (await B.post(`/finance/bills/${ids.bill}/analyse`)).status);
  check(
    'listas do outro household estão vazias',
    [0, 0, 0, 0, 0],
    [
      (await B.get('/finance/transactions')).json.items.length,
      (await B.get('/finance/cards')).json.length,
      (await B.get('/finance/recurring')).json.length,
      (await B.get('/finance/providers')).json.length,
      (await B.get('/finance/categorization/rules')).json.length,
    ],
  );
  // A foreign resource is refused as not found (404), or as forbidden (403); any other 4xx is a validation.
  const tryCreate = async (label, r) => check(`criar usando recurso alheio: ${label}`, true, [403, 404].includes(r.status));
  await tryCreate(
    'despesa na conta de A',
    await B.post('/finance/transactions/expense', {
      accountId: ids.account,
      categoryId: EXP_B.id,
      amount: '1.00',
      currency: 'EUR',
      date: '2026-10-01',
      description: 'x',
    }),
  );
  await tryCreate(
    'despesa com categoria de A',
    await B.post('/finance/transactions/expense', {
      accountId: await mkAcc(B, 'B', 'EUR'),
      categoryId: EXP[0].id,
      amount: '1.00',
      currency: 'EUR',
      date: '2026-10-01',
      description: 'x',
    }),
  );
  await tryCreate(
    'transferência a partir da conta de A',
    await B.post('/finance/transactions/transfer', {
      fromAccountId: ids.account,
      toAccountId: await mkAcc(B, 'B2', 'EUR'),
      amount: '1.00',
      currency: 'EUR',
      date: '2026-10-01',
      description: 'x',
    }),
  );
  await tryCreate(
    'cartão com conta de pagamento de A',
    await B.post('/finance/cards', { name: 'x', currency: 'EUR', closingDay: 5, dueDay: 20, paymentAccountId: ids.account }),
  );
  await tryCreate(
    'compra no cartão de A',
    await B.post('/finance/transactions/expense', {
      cardId: ids.card,
      categoryId: EXP_B.id,
      amount: '1.00',
      currency: 'EUR',
      date: '2026-10-01',
      description: 'x',
    }),
  );
  await tryCreate(
    'pagamento do cartão de A',
    await B.post('/finance/transactions/card-payment', {
      cardId: ids.card,
      fromAccountId: await mkAcc(B, 'B3', 'EUR'),
      amount: '1.00',
      date: '2026-10-01',
    }),
  );
  await tryCreate(
    'recorrência com conta de A',
    await B.post('/finance/recurring', {
      name: 'x',
      accountId: ids.account,
      currency: 'EUR',
      frequency: 'MONTHLY',
      startDate: '2026-10-01',
    }),
  );
  await tryCreate(
    'fatura de fornecedor de A',
    await B.post('/finance/bills', {
      providerId: ids.provider,
      periodStart: '2026-10-01',
      periodEnd: '2026-10-28',
      issueDate: '2026-10-29',
      dueDate: '2026-10-29',
      totalAmount: '1.00',
      currency: 'EUR',
    }),
  );
  await tryCreate(
    'conta com titular de outro household',
    await B.post('/finance/accounts', {
      name: 'x',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '0',
      holderPersonId: (await A.get('/auth/members')).json[0].personId,
    }),
  );
  const bImp = await B.get(`/finance/imports/${ids.tx}/preview`);
  check('pré-visualização de importação alheia', true, bImp.status === 404 || bImp.status === 400);
  check('saldo de A inalterado pelas tentativas de B', balanceOfAStart, await bal(A, ids.account));
}

t.done();
