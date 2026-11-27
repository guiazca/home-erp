// QA-001 performance dataset generator. usage: node gen.mjs <transactions> [seed] [dbName]
// Structure (accounts, cards, contracts, bills, ...) and one sample of every movement kind go through
// the API; the bulk goes in with SQL COPY, using the same row shape the API writes. The expected ledger is
// kept here in BigInt micro units, built only from the amounts the generator chose (no application code).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as C from './lib/common.mjs';

const N = Number(process.argv[2]);
const SEED = Number(process.argv[3] ?? 20261127);
const DB = process.argv[4] ?? `perf_${N}`;
const SPAN = N <= 100 ? 3 : N <= 1000 ? 12 : N <= 10000 ? 36 : 96; // months of history
const TODAY = '2026-11-27';
const rnd = C.mulberry32(SEED ^ N);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const iso = (d) => d.toISOString().slice(0, 10);
const day = (s) => new Date(`${s}T00:00:00Z`);
const addDays = (s, n) => iso(new Date(day(s).getTime() + n * 86400000));
const ym = (y, m0) => [y + Math.floor(m0 / 12), ((m0 % 12) + 12) % 12]; // m0 zero based
const dim = (y, m0) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
const dayOf = (y, m0, d) => { const [yy, mm] = ym(y, m0); return iso(new Date(Date.UTC(yy, mm, Math.min(d, dim(yy, mm))))); };
const START = dayOf(2026, 10 - (SPAN - 1), 1);
const SPAN_DAYS = Math.round((day(TODAY) - day(START)) / 86400000);
const randDate = () => addDays(START, int(0, SPAN_DAYS));
const money = (loC, hiC) => C.cents(int(loC, hiC));
let uuidSeq = 0;
const uuid = () => { // deterministic, v7 shaped
  const h = createHash('sha256').update(`${SEED}:${N}:${uuidSeq++}`).digest('hex');
  return `0192${h.slice(0, 4)}-${h.slice(4, 8)}-7${h.slice(9, 12)}-8${h.slice(13, 16)}-${h.slice(16, 28)}`;
};
/** Independent statement cycle: closes on `closingDay`; due the same month if dueDay > closingDay, else the next. */
function cycleClosing(y, m0, closingDay, dueDay) {
  const closing = dayOf(y, m0, closingDay);
  return { closing, start: addDays(dayOf(y, m0 - 1, closingDay), 1), due: dayOf(y, m0 + (dueDay > closingDay ? 0 : 1), dueDay) };
}
function cycleFor(date, card, offset = 0) {
  const d = day(date); const y = d.getUTCFullYear(); const m = d.getUTCMonth();
  const shift = date <= dayOf(y, m, card.closingDay) ? 0 : 1;
  const [yy, mm] = ym(y, m + shift + offset);
  return cycleClosing(yy, mm, card.closingDay, card.dueDay);
}

/* ---------------- oracle ---------------- */
const oracle = { delta: {}, statements: {}, flows: {} }; // flows[YYYY-MM|CUR] = {income, expense, linked}
const move = (acc, v) => { oracle.delta[acc] = (oracle.delta[acc] ?? 0n) + v; };
const stmt = (cardName, closing) => (oracle.statements[`${cardName}|${closing}`] ??= { total: 0n, paid: 0n });
const flow = (date, cur) => (oracle.flows[`${date.slice(0, 7)}|${cur}`] ??= { income: 0n, expense: 0n });

/* ---------------- database + API ---------------- */
C.psql('qa', `drop database if exists ${DB} with (force)`);
C.psql('qa', `create database ${DB}`);
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], { cwd: `${C.REPO}/apps/api`, env: { ...process.env, DATABASE_URL: C.dbUrl(DB) }, stdio: 'ignore' });
C.psql(DB, 'create extension if not exists pg_stat_statements');
const t0 = Date.now();
const srv = C.startApi(DB, { tag: `gen-${DB}` });
try {
  await srv.ready;
  const api = C.client();
  const post = (p, b) => C.must(api.post(p, b), `POST ${p}`);
  const get = (p) => C.must(api.get(p), `GET ${p}`);
  await post('/auth/register', { email: C.ADMIN, password: C.PASSWORD, displayName: 'QA Perf', householdName: 'Casa Sintética', baseCurrency: 'EUR' });
  const me = await get('/auth/me');
  const householdId = me.household.id;
  const userId = me.user.id;
  const categories = await get('/categories/flat');
  const expCats = categories.filter((c) => c.type === 'EXPENSE');
  const incCats = categories.filter((c) => c.type === 'INCOME');
  const people = [];
  for (const n of ['Pessoa Alfa', 'Pessoa Beta', 'Pessoa Gama']) people.push((await post('/people', { displayName: n })).id);

  const accounts = {};
  const mkAccount = async (key, name, type, currency, opening) => {
    const r = await post('/accounts', { name, kind: 'ASSET', type, currency, openingBalance: opening, openingBalanceDate: addDays(START, -1), institutionName: `Banco Sintético ${currency}`, holderPersonId: people[Object.keys(accounts).length % 3] });
    accounts[key] = { id: r.id, currency, opening: C.micro(opening) };
  };
  await mkAccount('main', 'Conta Principal', 'CHECKING', 'EUR', '250000.00');
  await mkAccount('joint', 'Conta Conjunta', 'CHECKING', 'EUR', '80000.00');
  await mkAccount('save', 'Poupança EUR', 'SAVINGS', 'EUR', '40000.00');
  await mkAccount('cash', 'Carteira', 'CASH', 'EUR', '500.00');
  await mkAccount('br', 'Conta BR', 'CHECKING', 'BRL', '900000.00');
  await mkAccount('brsave', 'Poupança BR', 'SAVINGS', 'BRL', '100000.00');

  const cards = [
    { key: 'A', name: 'Cartão A (histórico longo)', currency: 'EUR', closingDay: 25, dueDay: 8, pay: 'main', share: 0.6 },
    { key: 'B', name: 'Cartão B', currency: 'EUR', closingDay: 5, dueDay: 20, pay: 'joint', share: 0.25 },
    { key: 'BR', name: 'Cartão BR', currency: 'BRL', closingDay: 15, dueDay: 25, pay: 'br', share: 0.15 },
  ];
  for (const c of cards) c.id = (await post('/cards', { name: c.name, currency: c.currency, closingDay: c.closingDay, dueDay: c.dueDay, creditLimit: '900000.00', paymentAccountId: accounts[c.pay].id })).id;
  const cardRows = await get('/cards');
  for (const c of cards) c.accountId = cardRows.find((r) => r.id === c.id).accountId;
  const pickCard = () => { const r = rnd(); return r < 0.6 ? cards[0] : r < 0.85 ? cards[1] : cards[2]; };

  /* providers, contracts, bills */
  const billMonths = Math.min(SPAN, 48);
  const contracts = [];
  const bills = [];
  const services = ['ELECTRICITY', 'WATER', 'GAS', 'INTERNET', 'MOBILE', 'INSURANCE'];
  for (let i = 0; i < 6; i++) {
    const providerId = (await post('/providers', { name: `Fornecedor ${i + 1}`, serviceType: services[i], country: 'PT' })).id;
    const contractId = (await post('/contracts', { providerId, name: `Contrato ${i + 1}`, currency: 'EUR', contractedAmount: C.cents(3000 + i * 900), frequency: 'MONTHLY', priceType: i % 2 ? 'FIXED' : 'VARIABLE', categoryId: expCats[i % expCats.length].id, startDate: START, toleranceAmount: '2.00' })).id;
    contracts.push({ providerId, contractId });
  }
  for (let m = billMonths - 1; m >= 0; m--) {
    for (let i = 0; i < 6; i++) {
      const issue = dayOf(2026, 10 - m, 3 + i * 3);
      const total = money(2500 + i * 900, 4500 + i * 900);
      const id = (await post('/bills', { providerId: contracts[i].providerId, contractId: contracts[i].contractId, billNumber: `FT ${m}-${i}`, periodStart: dayOf(2026, 10 - m - 1, 1), periodEnd: dayOf(2026, 10 - m - 1, 31), issueDate: issue, dueDate: addDays(issue, 15), totalAmount: total, currency: 'EUR', consumption: String(int(80, 400)), consumptionUnit: 'kWh', lines: [{ description: 'Consumo', amount: total }] })).id;
      bills.push({ id, total, due: addDays(issue, 15), provider: i });
    }
  }

  /* recurring, calendar, budgets, rules, rates */
  const recStart = dayOf(2026, 10 - Math.min(SPAN - 1, 12), 1);
  for (let i = 0; i < 15; i++) {
    const r = await post('/recurring', { name: `Recorrência ${i + 1}`, categoryId: expCats[i % expCats.length].id, accountId: accounts.main.id, contractId: i < 6 ? contracts[i].contractId : undefined, expectedAmount: money(500, 9000), currency: 'EUR', frequency: i < 12 ? 'MONTHLY' : i < 14 ? 'WEEKLY' : 'ANNUAL', dayOfMonth: 1 + (i % 27), startDate: recStart, toleranceDays: 5 });
    await post(`/recurring/${r.id}/generate`, {});
  }
  for (let i = 0; i < 24; i++) await post('/calendar/events', { title: `Evento ${i + 1}`, startDate: dayOf(2026, 10 - (i % Math.min(SPAN, 12)), 1 + (i % 27)), kind: pick(['TAX', 'INSURANCE', 'OTHER']), frequency: i % 3 === 0 ? 'MONTHLY' : undefined, amount: i % 4 === 0 ? undefined : money(1000, 30000), currency: 'EUR' });
  for (let m = 0; m < Math.min(SPAN, 12); m++) for (let i = 0; i < 10; i++) await C.must(api.put('/budgets/limits', { month: dayOf(2026, 10 - m, 15), categoryId: expCats[i].id, currency: 'EUR', plannedAmount: money(10000, 90000) }), 'budget');
  for (let i = 0; i < 30; i++) await post('/categorization/rules', { pattern: `loja ${i}`, matchType: 'CONTAINS', categoryId: expCats[i % expCats.length].id });
  for (let m = SPAN - 1; m >= 0; m--) await post('/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: `0.1${int(5, 8)}${int(10, 99)}`, referenceDate: dayOf(2026, 10 - m, 1), source: 'taxa sintética QA' });

  /* benefit card */
  const benefit = (await post('/benefit-cards', { name: 'Alimentação', currency: 'EUR', holderPersonId: people[0], openingBalance: '0.00', openingBalanceDate: addDays(START, -1) }));
  const benefitAccountId = benefit.accountId ?? benefit.id;
  for (let m = Math.min(SPAN, 12) - 1; m >= 0 && N > 100; m--) await post(`/benefit-cards/${benefit.id}/top-ups`, { amount: '150.00', date: dayOf(2026, 10 - m, 1) });
  if (N <= 100) await post(`/benefit-cards/${benefit.id}/top-ups`, { amount: '150.00', date: dayOf(2026, 10, 1) });
  await post(`/benefit-cards/${benefit.id}/purchases`, { amount: '12.50', date: dayOf(2026, 10, 3), description: 'Almoço benefício', categoryId: expCats[0].id });

  /* investments registry (not transactions) */
  const pf = await api.post('/investments/portfolios', { name: 'Carteira sintética', currency: 'BRL' });
  if (pf.status > 299) console.log('portfolio skipped', pf.status);

  /* ---- API samples of the special movements (card still without history) ---- */
  const addInstallmentOracle = (card, purchase, count, each, cat) => {
    for (let i = 0; i < count; i++) {
      const cy = cycleFor(purchase, card, i);
      stmt(card.name, cy.closing).total += each;
      move(card.accountId, -each);
      flow(cy.due, card.currency).expense += each;
    }
  };
  const nApiPlans = N <= 100 ? 1 : 3;
  const apiPlanSize = N <= 100 ? 6 : 12;
  for (let i = 0; i < nApiPlans; i++) {
    const card = cards[i % 3]; const purchase = dayOf(2026, 10 - (i % 2), 10); const each = C.micro(money(1000, 9000));
    await post('/transactions/installment-purchase', { cardId: card.id, categoryId: expCats[3].id, totalAmount: C.dec(each * BigInt(apiPlanSize)), installmentCount: apiPlanSize, currency: card.currency, purchaseDate: purchase, description: `Parcelada API ${i}` });
    addInstallmentOracle(card, purchase, apiPlanSize, each);
  }
  for (let i = 0; i < 2; i++) { // EUR transfer with fee
    const amount = money(5000, 50000); const fee = money(50, 300); const date = dayOf(2026, 10, 2 + i);
    await post('/transactions/transfer', { fromAccountId: accounts.main.id, toAccountId: accounts.save.id, amount, currency: 'EUR', feeAmount: fee, feeCategoryId: expCats[1].id, date, description: `Transferência com tarifa ${i}` });
    move(accounts.main.id, -C.micro(amount) - C.micro(fee)); move(accounts.save.id, C.micro(amount)); flow(date, 'EUR').expense += C.micro(fee);
  }
  { // cross currency transfer
    const date = dayOf(2026, 10, 5);
    await post('/transactions/transfer', { fromAccountId: accounts.main.id, toAccountId: accounts.br.id, amount: '1000.00', currency: 'EUR', receivedAmount: '6000.00', receivedCurrency: 'BRL', exchangeRate: '6', date, description: 'Transferência EUR para BRL' });
    move(accounts.main.id, -C.micro('1000')); move(accounts.br.id, C.micro('6000'));
  }
  const nRefunds = Math.max(2, Math.min(80, Math.round(N / 200)));
  for (let i = 0; i < nRefunds; i++) {
    const amount = money(2000, 20000); const back = C.cents(int(500, 2000)); const d = dayOf(2026, 10 - (i % Math.min(SPAN, 3)), 2 + (i % 20)); const cat = expCats[i % expCats.length].id;
    const e = await post('/transactions/expense', { accountId: accounts.main.id, categoryId: cat, amount, currency: 'EUR', date: d, description: `Compra reembolsável ${i}` });
    const c = await post('/transactions/income', { accountId: accounts.main.id, categoryId: incCats[0].id, amount: back, currency: 'EUR', date: addDays(d, 2), description: `Reembolso ${i}` });
    await post('/refunds/links', { creditTransactionId: c.id, allocations: [{ expenseTransactionId: e.id, amount: back }] });
    move(accounts.main.id, -C.micro(amount) + C.micro(back));
    flow(d, 'EUR').expense += C.micro(amount);
    flow(addDays(d, 2), 'EUR').income += C.micro(back);
    flow(addDays(d, 2), 'EUR').income -= C.micro(back); flow(addDays(d, 2), 'EUR').expense -= C.micro(back); // linked part (ADR-0019)
  }
  { // one confirmed import
    const lines = N <= 100 ? 8 : 100;
    const parts = ['Data;Descricao;Valor']; const amounts = [];
    for (let i = 0; i < lines; i++) { const a = int(100, 9000); const d = dayOf(2026, 10, 1 + (i % 25)); parts.push(`${d};Loja importada ${i};-${C.cents(a).slice(0, -4)}`); amounts.push({ a: C.micro(C.cents(a)), d }); }
    const prev = await post('/imports', { accountId: accounts.joint.id, filename: 'qa-gen.csv', content: parts.join('\n'), mapping: { date: 'Data', description: 'Descricao', amount: 'Valor', dateFormat: 'ISO', decimalSeparator: '.' } });
    const done = await post(`/imports/${prev.batchId}/confirm`, { selections: prev.records.map((r) => ({ recordId: r.id, categoryId: expCats[2].id })) });
    if (done.imported !== lines) throw new Error(`import: ${JSON.stringify(done).slice(0, 300)}`);
    for (const x of amounts) { move(accounts.joint.id, -x.a); flow(x.d, 'EUR').expense += x.a; }
  }
  // benefit movements in the oracle
  { const tops = N > 100 ? Math.min(SPAN, 12) : 1; move(benefitAccountId, C.micro('150') * BigInt(tops) - C.micro('12.50')); flow(dayOf(2026, 10, 3), 'EUR').expense += C.micro('12.50'); }

  /* ---------------- bulk by SQL ---------------- */
  const apiCount = Number(C.one(DB, 'select count(*) from transactions'));
  const reserved = cards.length; // one cancelled "trigger" expense per card, through the API
  let remaining = N - apiCount - reserved;
  if (remaining < 10) throw new Error(`N too small: api already created ${apiCount}`);
  const esc = (v) => (v === null || v === undefined ? '\\N' : String(v).replace(/\\/g, '\\\\').replace(/\t/g, ' ').replace(/\n/g, ' '));
  const T = { merchants: [], transactions: [], postings: [], audit_events: [], card_statements: [], installment_plans: [], installments: [], import_batches: [], imported_records: [], reconciliation_matches: [], transaction_revisions: [] };
  const push = (t, ...v) => T[t].push(v.map(esc).join('\t'));
  const merchants = [];
  for (let i = 0; i < 120; i++) { const id = uuid(); merchants.push(id); push('merchants', id, householdId, `Loja ${i}`, `loja ${i}`, `${START}T00:00:00Z`, `${START}T00:00:00Z`); }
  const existing = new Map(C.rows(DB, 'select "cardId", "closingDate", id from card_statements').map((r) => [`${r[0]}|${r[1]}`, r[2]]));
  const statementId = (card, cy) => {
    const k = `${card.id}|${cy.closing}`;
    let id = existing.get(k);
    if (!id) { id = uuid(); existing.set(k, id); push('card_statements', id, card.id, cy.start, cy.closing, cy.closing, cy.due, 0, 0, 0, 0, card.currency, cy.closing < TODAY ? 'CLOSED' : 'OPEN', `${cy.start}T00:00:00Z`, `${cy.start}T00:00:00Z`); }
    return id;
  };
  let seq = 0;
  const words = ['Supermercado', 'Combustível', 'Farmácia', 'Restaurante', 'Café', 'Transportes', 'Livraria', 'Padaria', 'Mercado', 'Oficina', 'Ginásio', 'Escola'];
  function tx({ kind, date, description, postings, status = 'CLEARED', cardStatementId = null, installmentId = null, importedRecordId = null, merchant = true, provenance = 'MANUAL' }) {
    const id = uuid(); seq++;
    // Distinct creation instants, as rows written one by one by the application have.
    const created = new Date(day(date).getTime() + 8 * 3600000 + (seq % 40000) * 1000 + (seq % 997)).toISOString();
    push('transactions', id, householdId, kind, status, description, date, merchant && rnd() < 0.7 ? pick(merchants) : null, '{}', provenance, installmentId, cardStatementId, importedRecordId, created, created);
    for (const p of postings) push('postings', uuid(), id, p.account ?? null, p.category ?? null, C.dec(p.amount), p.currency, created);
    push('audit_events', uuid(), householdId, 'HUMAN', userId, `transaction.created.${kind.toLowerCase()}`, 'Transaction', id, '{}', created);
    remaining--;
    if (status !== 'CANCELLED') for (const p of postings) {
      const a = accountCurrency.get(p.account);
      if (p.account && a === p.currency) move(p.account, p.amount);
      if (p.category && kind !== 'BENEFIT_LOAD') { if (catType.get(p.category) === 'INCOME') flow(date, p.currency).income -= p.amount; else flow(date, p.currency).expense += p.amount; }
    }
    return { id, created };
  }
  const accountCurrency = new Map([...Object.values(accounts).map((a) => [a.id, a.currency]), ...cards.map((c) => [c.accountId, c.currency])]);
  const catType = new Map(categories.map((c) => [c.id, c.type]));
  const amountP = () => C.micro(money(150, 12000));

  // 1. bill debits for older bills (linked through the API afterwards)
  const billLinks = [];
  for (const b of bills.filter((x) => x.due < '2026-10-15')) {
    if (billLinks.length >= Math.floor(N * 0.04)) break;
    const v = C.micro(b.total);
    const t = tx({ kind: 'EXPENSE', date: b.due, description: `Débito direto Fornecedor ${b.provider + 1}`, merchant: false, postings: [{ account: accounts.main.id, amount: -v, currency: 'EUR' }, { category: expCats[b.provider % expCats.length].id, amount: v, currency: 'EUR' }] });
    billLinks.push({ billId: b.id, transactionId: t.id });
  }
  // 2. installment plans (about 5% of the rows)
  let instRows = Math.floor(N * 0.05);
  while (instRows >= 3) {
    const count = Math.min(instRows, pick([3, 6, 10, 12, 24])); instRows -= count;
    const card = pickCard(); const purchase = randDate(); const each = C.micro(money(1000, 20000)); const planId = uuid(); const cat = pick(expCats).id;
    push('installment_plans', planId, householdId, card.id, `Compra parcelada ${planId.slice(-6)}`, C.dec(each * BigInt(count)), C.dec(each * BigInt(count)), card.currency, count, cycleFor(purchase, card).due, purchase, `${purchase}T10:00:00Z`, `${purchase}T10:00:00Z`);
    for (let i = 0; i < count; i++) {
      const cy = cycleFor(purchase, card, i); const instId = uuid(); const sid = statementId(card, cy);
      push('installments', instId, planId, i + 1, C.dec(each), card.currency, cy.due, 'BILLED', sid, `${purchase}T10:00:00Z`, `${purchase}T10:00:00Z`);
      tx({ kind: 'EXPENSE', date: cy.due, description: `Compra parcelada ${planId.slice(-6)} (${i + 1}/${count})`, cardStatementId: sid, installmentId: instId, postings: [{ account: card.accountId, amount: -each, currency: card.currency }, { category: cat, amount: each, currency: card.currency }] });
      stmt(card.name, cy.closing).total += each;
    }
  }
  // 3. card purchases (25%)
  for (let i = Math.floor(N * 0.25); i > 0 && remaining > 5; i--) {
    const card = pickCard(); const date = randDate(); const v = amountP(); const cy = cycleFor(date, card);
    tx({ kind: 'EXPENSE', date, description: `${pick(words)} loja ${int(0, 200)}`, cardStatementId: statementId(card, cy), postings: [{ account: card.accountId, amount: -v, currency: card.currency }, { category: pick(expCats).id, amount: v, currency: card.currency }] });
    stmt(card.name, cy.closing).total += v;
  }
  // 4. card payments: every statement already due is paid in full, on its due date
  const allStatements = new Map();
  for (let m = -1; m <= SPAN + 1; m++) for (const card of cards) { const [y, mm] = ym(2026, 10 - m); const cy = cycleClosing(y, mm, card.closingDay, card.dueDay); allStatements.set(`${card.name}|${cy.closing}`, { card, cy }); }
  for (const [key, { card, cy }] of allStatements) {
    const s = oracle.statements[key];
    if (!s || cy.due > TODAY || cy.closing >= TODAY || s.total <= 0n || remaining <= 5) continue;
    const from = accounts[card.pay].id;
    tx({ kind: 'CARD_PAYMENT', date: cy.due, description: `Pagamento de fatura — ${card.name}`, merchant: false, cardStatementId: statementId(card, cy), postings: [{ account: card.accountId, amount: s.total, currency: card.currency }, { account: from, amount: -s.total, currency: card.currency }] });
    s.paid += s.total;
  }
  // 5. transfers (6%)
  for (let i = Math.floor(N * 0.06); i > 0 && remaining > 5; i--) {
    const date = randDate();
    if (rnd() < 0.2) {
      const eur = C.micro(money(10000, 50000)); const brl = eur * 6n;
      tx({ kind: 'TRANSFER', date, description: 'Envio para o Brasil', merchant: false, postings: [{ account: accounts.main.id, amount: -eur, currency: 'EUR' }, { account: accounts.br.id, amount: brl, currency: 'BRL' }, { account: accounts.br.id, amount: eur, currency: 'EUR' }, { account: accounts.main.id, amount: -brl, currency: 'BRL' }] });
    } else {
      const v = C.micro(money(2000, 40000)); const [a, b] = pick([['main', 'joint'], ['main', 'save'], ['joint', 'cash'], ['br', 'brsave']]); const cur = accounts[a].currency;
      const postings = [{ account: accounts[a].id, amount: -v, currency: cur }, { account: accounts[b].id, amount: v, currency: cur }];
      if (rnd() < 0.25) { const fee = C.micro(money(30, 200)); postings.push({ account: accounts[a].id, amount: -fee, currency: cur }, { category: expCats[1].id, amount: fee, currency: cur }); }
      tx({ kind: 'TRANSFER', date, description: 'Transferência interna', merchant: false, postings });
    }
  }
  // 6. income (8%), cancelled expenses (2%)
  for (let i = Math.floor(N * 0.08); i > 0 && remaining > 5; i--) {
    const br = rnd() < 0.15; const acc = br ? accounts.br : pick([accounts.main, accounts.joint]); const v = C.micro(money(5000, 250000));
    tx({ kind: 'INCOME', date: randDate(), description: pick(['Salário', 'Rendimento', 'Juros', 'Venda']), postings: [{ account: acc.id, amount: v, currency: acc.currency }, { category: pick(incCats).id, amount: -v, currency: acc.currency }] });
  }
  for (let i = Math.floor(N * 0.02); i > 0 && remaining > 5; i--) {
    const v = amountP();
    const t = tx({ kind: 'EXPENSE', status: 'CANCELLED', date: randDate(), description: `${pick(words)} anulada`, postings: [{ account: accounts.main.id, amount: -v, currency: 'EUR' }, { category: pick(expCats).id, amount: v, currency: 'EUR' }] });
    push('transaction_revisions', uuid(), t.id, 1, '{"status":"CLEARED"}', 'anulação sintética', 'HUMAN', userId, t.created);
  }
  // 7. bank expenses fill the rest; 30% of them arrived through imports (monthly batches per account)
  const batches = new Map();
  while (remaining > 0) {
    const br = rnd() < 0.18; const key = br ? 'br' : pick(['main', 'main', 'main', 'joint', 'cash']); const acc = accounts[key]; const v = amountP(); const date = randDate();
    const description = `${pick(words)} loja ${int(0, 200)}`;
    let importedRecordId = null; let batch = null; let line = 0;
    if (rnd() < 0.3) {
      const bk = `${key}|${date.slice(0, 7)}`;
      batch = batches.get(bk) ?? batches.set(bk, { id: uuid(), account: acc.id, month: date.slice(0, 7), n: 0 }).get(bk);
      importedRecordId = uuid(); line = ++batch.n + 1;
    }
    const t = tx({ kind: 'EXPENSE', date, description, importedRecordId, provenance: importedRecordId ? 'NORMALIZED' : 'MANUAL', postings: [{ account: acc.id, amount: -v, currency: acc.currency }, { category: pick(expCats).id, amount: v, currency: acc.currency }] });
    if (importedRecordId) {
      push('imported_records', importedRecordId, batch.id, JSON.stringify({ Data: date, Descricao: description, Valor: C.dec(-v) }), line, date, C.dec(-v), acc.currency, description, createHash('sha256').update(`${acc.id}|${date}|${C.dec(-v)}|${description}`).digest('hex'), false, true, t.created);
      push('reconciliation_matches', uuid(), t.id, 100, 'MATCHED', true, t.created);
    }
  }
  for (const b of batches.values()) push('import_batches', b.id, householdId, b.account, 'csv', 'generic-csv', 'CONFIRMED', b.n, 0, b.n, `${b.month}-28T10:00:00Z`, `${b.month}-28T10:05:00Z`);

  const COPY = {
    merchants: 'id,"householdId",name,"normalizedName","createdAt","updatedAt"',
    card_statements: 'id,"cardId","periodStart","periodEnd","closingDate","dueDate","totalAmount","paidAmount","creditBroughtForward","creditApplied",currency,status,"createdAt","updatedAt"',
    installment_plans: 'id,"householdId","cardId",description,"principalAmount","financedAmount",currency,"installmentCount","firstDueDate","purchaseDate","createdAt","updatedAt"',
    installments: 'id,"planId",sequence,amount,currency,"dueDate",status,"cardStatementId","createdAt","updatedAt"',
    import_batches: 'id,"householdId","accountId",format,adapter,status,"totalRecords","duplicateRecords","importedRecords","createdAt","confirmedAt"',
    imported_records: 'id,"batchId","rawData","lineNumber","parsedDate","parsedAmount","parsedCurrency","parsedDescription",fingerprint,"isDuplicate","isImported","createdAt"',
    transactions: 'id,"householdId",kind,status,description,date,"merchantId",tags,provenance,"installmentId","cardStatementId","importedRecordId","createdAt","updatedAt"',
    postings: 'id,"transactionId","accountId","categoryId",amount,currency,"createdAt"',
    audit_events: 'id,"householdId","actorType","actorId",action,"entityType","entityId","changedFields","occurredAt"',
    reconciliation_matches: 'id,"transactionId",score,state,"isConfirmed","createdAt"',
    transaction_revisions: 'id,"transactionId",revision,"previousState",reason,"actorType","actorId","createdAt"',
  };
  for (const [table, cols] of Object.entries(COPY)) if (T[table].length) C.psql(DB, `copy ${table} (${cols}) from stdin`, { input: `${T[table].join('\n')}\n` });

  /* The application recomputes its own statement totals: one expense per card, cancelled at once. */
  await api.get('/auth/me'); // the synchronous COPY blocks this process past keep-alive: flush the stale socket
  await api.get('/auth/me');
  for (const card of cards) {
    const r = await post('/transactions/expense', { cardId: card.id, categoryId: expCats[0].id, amount: '1.00', currency: card.currency, date: TODAY, description: 'gatilho de recálculo (anulado)' });
    await C.must(api.del(`/transactions/${r.id}`, { reason: 'gatilho de recálculo QA' }), 'cancel trigger');
  }
  for (const l of billLinks) await post(`/bills/${l.billId}/payments`, { transactionId: l.transactionId });
  await post('/inbox/run-checks', {});
  C.psql(DB, 'vacuum analyze');

  /* ---------------- verification ---------------- */
  const checks = [];
  const check = (name, expected, actual, extra) => checks.push({ name, ok: String(expected) === String(actual), expected: String(expected), actual: String(actual), ...(extra ?? {}) });
  check('transaction rows', N, C.one(DB, 'select count(*) from transactions'));
  check('unbalanced (transaction, currency) groups', 0, C.one(DB, 'select count(*) from (select "transactionId", currency from postings group by 1,2 having sum(amount) <> 0) x'));
  check('transactions with fewer than 2 postings', 0, C.one(DB, 'select count(*) from transactions t where (select count(*) from postings p where p."transactionId" = t.id) < 2'));
  const apiAccounts = await get('/accounts');
  const openings = new Map([...Object.values(accounts).map((a) => [a.id, a.opening])]);
  let accountsChecked = 0;
  const balanceEvidence = [];
  for (const a of apiAccounts) {
    const expected = (openings.get(a.id) ?? 0n) + (oracle.delta[a.id] ?? 0n);
    check(`balance ${a.name} ${a.currency}`, C.dec(expected), C.dec(C.micro(a.balance)));
    balanceEvidence.push({ account: a.name, currency: a.currency, oracle: C.dec(expected), api: a.balance });
    accountsChecked++;
  }
  const apiCards = await get('/cards');
  let statementsChecked = 0; let statementMismatch = 0; const samples = [];
  for (const card of cards) {
    const list = await get(`/cards/${card.id}/statements`);
    let totals = 0n; let paid = 0n;
    for (const s of list) {
      const o = oracle.statements[`${card.name}|${s.closingDate}`] ?? { total: 0n, paid: 0n };
      statementsChecked++;
      if (C.micro(s.totalAmount) !== o.total || C.micro(s.paidAmount) !== o.paid) { statementMismatch++; if (samples.length < 5) samples.push({ card: card.name, closing: s.closingDate, api: [s.totalAmount, s.paidAmount], oracle: [C.dec(o.total), C.dec(o.paid)] }); }
      totals += C.micro(s.totalAmount); paid += C.micro(s.paidAmount);
    }
    const debt = C.micro(apiCards.find((c) => c.id === card.id).currentDebt);
    check(`card ${card.key}: statements total - paid = -(oracle card balance)`, C.dec(-(oracle.delta[card.accountId] ?? 0n)), C.dec(totals - paid));
    check(`card ${card.key}: currentDebt`, C.dec(-(oracle.delta[card.accountId] ?? 0n) > 0n ? -(oracle.delta[card.accountId] ?? 0n) : 0n), C.dec(debt));
    const expectedStatements = Object.keys(oracle.statements).filter((k) => k.startsWith(`${card.name}|`)).filter((k) => !list.some((s) => `${card.name}|${s.closingDate}` === k));
    check(`card ${card.key}: no oracle statement missing in API`, 0, expectedStatements.length);
  }
  check('statement total/paid mismatches', 0, statementMismatch, { samples, statementsChecked });
  const dash = await get('/dashboard/summary');
  for (const cur of ['EUR', 'BRL']) {
    const o = oracle.flows[`2026-11|${cur}`] ?? { income: 0n, expense: 0n };
    const a = dash.month.byCurrency.find((x) => x.currency === cur) ?? { income: '0', expense: '0' };
    check(`dashboard 2026-11 ${cur} income`, C.dec(o.income), C.dec(C.micro(a.income)));
    check(`dashboard 2026-11 ${cur} expense`, C.dec(o.expense), C.dec(C.micro(a.expense)));
  }
  // Walk every page of the transaction list: nothing missing, nothing twice.
  const seen = new Set(); let dup = 0; let cursor = null; let pages = 0; const pageMs = [];
  do {
    const r = await api.get(`/transactions?limit=200${cursor ? `&cursor=${cursor}` : ''}`);
    if (r.status !== 200) throw new Error(`page ${pages}: ${r.status}`);
    for (const i of r.json.items) { if (seen.has(i.id)) dup++; seen.add(i.id); }
    cursor = r.json.nextCursor; pages++; pageMs.push(Math.round(r.ms * 10) / 10);
  } while (cursor);
  check('list pages: unique rows = non cancelled rows', C.one(DB, "select count(*) from transactions where status <> 'CANCELLED'"), seen.size, { pages });
  check('list pages: duplicates', 0, dup);

  const sizes = Object.fromEntries(C.rows(DB, "select relname, n_live_tup from pg_stat_user_tables where n_live_tup > 0 order by n_live_tup desc"));
  const meta = {
    N, seed: SEED, rngSeed: SEED ^ N, db: DB, spanMonths: SPAN, from: START, today: TODAY, createdByApi: apiCount, createdBySql: N - apiCount - reserved, apiTriggerRows: reserved,
    householdId, userId, accounts: Object.fromEntries(Object.entries(accounts).map(([k, a]) => [k, { id: a.id, currency: a.currency }])), benefitId: benefit.id,
    cards: cards.map((c) => ({ key: c.key, id: c.id, accountId: c.accountId, currency: c.currency, pay: c.pay, closingDay: c.closingDay, dueDay: c.dueDay, statements: Number(C.one(DB, `select count(*) from card_statements where "cardId"='${c.id}'`)), transactions: Number(C.one(DB, `select count(distinct "transactionId") from postings where "accountId"='${c.accountId}'`)) })),
    expCats: expCats.map((c) => c.id), incCats: incCats.map((c) => c.id), providerIds: contracts.map((c) => c.providerId), contractIds: contracts.map((c) => c.contractId), billIds: bills.slice(-12).map((b) => b.id), people,
    dbSize: C.one(DB, 'select pg_size_pretty(pg_database_size(current_database()))'), tableRows: sizes, seconds: Math.round((Date.now() - t0) / 1000),
    pagesWalk: { pages, firstPagesMs: pageMs.slice(0, 5), lastPagesMs: pageMs.slice(-5), maxMs: Math.max(...pageMs), summary: C.summary(pageMs) },
  };
  C.saveJson(`meta-${DB}.json`, meta);
  C.saveJson(`verify-${DB}.json`, { checks, balanceEvidence, statementsChecked, accountsChecked });
  const failed = checks.filter((c) => !c.ok);
  console.log(JSON.stringify({ db: DB, N, apiCount, seconds: meta.seconds, size: meta.dbSize, checks: checks.length, failed: failed.length, statementsChecked, pages, cards: meta.cards.map((c) => `${c.key}: ${c.transactions} tx / ${c.statements} faturas`) }));
  for (const f of failed) console.log('FAIL', JSON.stringify(f));
} finally {
  await srv.stop();
}
