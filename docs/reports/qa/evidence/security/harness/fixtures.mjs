// Fixture factory: every `ref(kind)` marker in a route template becomes a fresh
// record of the chosen household. A single marker can be resolved against a
// FOREIGN household instead, which is how nested-id BOLA is tested.
import { must, uniq, sql, invite, register, client, email, PASSWORD } from './lib.mjs';

export const ref = (kind, field = 'id', tag = '') => ({ $ref: kind, field, tag });

const today = new Date();
export const iso = (offsetDays = 0) => new Date(today.getTime() + offsetDays * 86_400_000).toISOString().slice(0, 10);
export const monthStart = () => iso(0).slice(0, 8) + '01';

/** A household as seen by a writer who owns fixtures in it. */
export function household(name, writer, adminForInvites = null) {
  const H = { name, w: writer, canary: `CANARY-${name}-${Math.random().toString(36).slice(2, 8)}`, ids: new Set([writer.householdId]), adminForInvites };
  H.label = (p) => `${H.canary} ${uniq(p)}`;
  const post = async (p, b) => must(await writer.c.post(p, b), `${name} POST ${p}`);
  const get = async (p) => must(await writer.c.get(p), `${name} GET ${p}`);
  const keep = (o) => {
    for (const v of Object.values(o)) if (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v)) H.ids.add(v);
    return o;
  };
  let cats;
  const categories = async () => (cats ??= await get('/categories/flat'));
  const cat = async (type) => (await categories()).find((c) => c.type === type && c.parentId).id;

  const make = {
    async account(extra = {}) {
      const a = await post('/accounts', { name: H.label('acc'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000.00', ...extra });
      return { id: a.id };
    },
    async expenseCategory() { return { id: await cat('EXPENSE') }; },
    async incomeCategory() { return { id: await cat('INCOME') }; },
    async freshCategory() { const c = await post('/categories', { name: H.label('cat'), type: 'EXPENSE' }); return { id: c.id }; },
    async person() { const p = await post('/people', { displayName: H.label('person') }); return { id: p.id }; },
    async institution() {
      const name = H.label('inst').slice(0, 90);
      const a = await post('/accounts', { name: H.label('acc'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', institutionName: name });
      return { id: a.institutionId, accountId: a.id };
    },
    async card() {
      const c = await post('/cards', { name: H.label('card'), currency: 'EUR', closingDay: 20, dueDay: 28, creditLimit: '9000' });
      const list = await get('/cards');
      const row = list.find((x) => x.id === c.id);
      return { id: c.id, accountId: row.accountId };
    },
    async cardWithPurchase() {
      const c = await make.card();
      const cardCat = await cat('EXPENSE');
      const t = await post('/transactions/expense', { cardId: c.id, categoryId: cardCat, amount: '100.00', currency: 'EUR', date: iso(-40), description: H.label('cardbuy') });
      return { id: c.id, accountId: c.accountId, purchaseId: t.id, statementId: t.cardStatementId };
    },
    async unassigned() {
      const c = await make.cardWithPurchase();
      // Legacy shape (movement on the card account without statement): simulated in my own database.
      sql(`update transactions set "cardStatementId"=null where id='${c.purchaseId}'`);
      return { id: c.id, transactionId: c.purchaseId };
    },
    async expense(extra = {}) {
      const acc = extra.accountId ?? (await make.account()).id;
      const t = await post('/transactions/expense', { accountId: acc, categoryId: await cat('EXPENSE'), amount: extra.amount ?? '40.00', currency: 'EUR', date: extra.date ?? iso(-3), description: H.label('exp') });
      return { id: t.id, accountId: acc };
    },
    async income(extra = {}) {
      const acc = extra.accountId ?? (await make.account()).id;
      const t = await post('/transactions/income', { accountId: acc, categoryId: await cat('INCOME'), amount: extra.amount ?? '10.00', currency: 'EUR', date: extra.date ?? iso(-2), description: H.label('inc') });
      return { id: t.id, accountId: acc };
    },
    async pair() {
      const a = await make.account();
      const b = await make.account();
      const amount = `${100 + Math.floor(Math.random() * 800)}.${10 + Math.floor(Math.random() * 80)}`;
      const d = await make.expense({ accountId: a.id, amount });
      const c = await make.income({ accountId: b.id, amount, date: iso(-3) });
      return { debitId: d.id, creditId: c.id };
    },
    async refundable() {
      const acc = (await make.account()).id;
      const e = await make.expense({ accountId: acc, amount: '40.00' });
      const i = await make.income({ accountId: acc, amount: '10.00' });
      return { expenseId: e.id, creditId: i.id };
    },
    async refundLink() {
      const r = await make.refundable();
      const res = await post('/refunds/links', { creditTransactionId: r.creditId, allocations: [{ expenseTransactionId: r.expenseId, amount: '10.00' }] });
      const d = await get(`/transactions/${r.creditId}/refunds`);
      const linkId = JSON.stringify(d).match(/"linkId":"([0-9a-f-]{36})"/)?.[1] ?? sql(`select id from transaction_refund_links where "creditTransactionId"='${r.creditId}' and "unlinkedAt" is null`);
      return { id: linkId, creditId: r.creditId, expenseId: r.expenseId, res };
    },
    async provider() { const p = await post('/providers', { name: H.label('prov').slice(0, 110) }); return { id: p.id }; },
    async contract() {
      const prov = await make.provider();
      const c = await post('/contracts', { providerId: prov.id, name: H.label('ctr').slice(0, 110), currency: 'EUR', startDate: iso(-400), contractedAmount: '50.00', categoryId: await cat('EXPENSE') });
      return { id: c.id, providerId: prov.id };
    },
    async bill(extra = {}) {
      const ctr = extra.contract ?? (await make.contract());
      const b = await post('/bills', { providerId: ctr.providerId, contractId: ctr.id, periodStart: iso(-60), periodEnd: iso(-31), issueDate: iso(-30), dueDate: iso(-5), totalAmount: '40.00', currency: 'EUR', billNumber: uniq('B'), lines: [{ description: H.label('line').slice(0, 150), amount: '40.00' }] });
      return { id: b.id, providerId: ctr.providerId, contractId: ctr.id };
    },
    async contractDebit() {
      const ctr = await make.contract();
      const e = await make.expense({ amount: '77.00' });
      return { id: ctr.id, transactionId: e.id };
    },
    async paidBill() {
      const b = await make.bill();
      const e = await make.expense({ amount: '40.00' });
      await post(`/bills/${b.id}/payments`, { transactionId: e.id });
      return { ...b, transactionId: e.id, accountId: e.accountId };
    },
    async returnedBill() {
      const b = await make.paidBill();
      const i = await make.income({ accountId: b.accountId, amount: '10.00' });
      await post('/refunds/links', { creditTransactionId: i.id, allocations: [{ expenseTransactionId: b.transactionId, amount: '10.00' }] });
      return b;
    },
    async adjustment() {
      const b = await make.returnedBill();
      await post(`/bills/${b.id}/adjustments`, { kind: 'REDUCTION', amount: '10.00' });
      const adjustmentId = sql(`select id from bill_adjustments where "billId"='${b.id}' order by "createdAt" desc limit 1`);
      return { billId: b.id, adjustmentId };
    },
    async rule() {
      const r = await post('/categorization/rules', { pattern: H.label('rule').slice(0, 150), categoryId: await cat('EXPENSE') });
      return { id: r.id };
    },
    async recurring() {
      const r = await post('/recurring', { name: H.label('rec').slice(0, 110), currency: 'EUR', frequency: 'MONTHLY', startDate: iso(-45), expectedAmount: '40.00', categoryId: await cat('EXPENSE') });
      return { id: r.id };
    },
    async charge() {
      const r = await make.recurring();
      await writer.c.post(`/recurring/${r.id}/generate`, {});
      const chargeId = sql(`select id from expected_charges where "ruleId"='${r.id}' and status in ('EXPECTED','MISSING') order by "dueDate" limit 1`);
      const e = await make.expense({ amount: '40.00' });
      return { id: chargeId, ruleId: r.id, transactionId: e.id };
    },
    async importBatch() {
      const acc = (await make.account()).id;
      const desc = `${H.canary} line ${uniq('imp')}`;
      const content = `date,description,amount\n${iso(-4)},${desc},-12.34\n`;
      const r = await post('/imports', { accountId: acc, filename: `${H.canary}.csv`, content, mapping: { date: 'date', description: 'description', amount: 'amount' } });
      return { id: r.batchId, recordId: r.records[0].id, accountId: acc };
    },
    async reviewItem() {
      const id = crypto.randomUUID();
      sql(`insert into review_items (id,"householdId",kind,severity,title,description,status,"createdAt","updatedAt") values ('${id}','${writer.householdId}','UNCATEGORIZED','LOW','${H.canary} item','${H.canary}','OPEN',now(),now())`);
      H.ids.add(id);
      return { id };
    },
    async portfolio() { const p = await post('/investments/portfolios', { name: H.label('pf').slice(0, 70) }); return { id: p.id }; },
    async asset() { const a = await post('/investments/assets', { assetClass: 'ACAO', code: 'C' + Math.random().toString(36).slice(2, 10).toUpperCase(), name: H.label('asset').slice(0, 110) }); return { id: a.id }; },
    async benefitCard() { const b = await post('/benefit-cards', { name: H.label('bc'), currency: 'EUR', openingBalance: '300.00' }); return { id: b.id }; },
    async benefitPurchase() {
      const b = await make.benefitCard();
      const p = await post(`/benefit-cards/${b.id}/purchases`, { amount: '25.00', date: iso(-2), description: H.label('bp'), categoryId: await cat('EXPENSE') });
      const purchaseId = p.id ?? p.transactionId ?? p.purchaseId;
      return { id: b.id, purchaseId };
    },
    async calendarEvent() {
      const e = await post('/calendar/events', { title: H.label('ev').slice(0, 130), startDate: iso(10), personId: (await make.person()).id });
      return { id: e.id };
    },
    async budgetLine() {
      const categoryId = await cat('EXPENSE');
      await writer.c.put('/budgets/limits', { month: monthStart(), categoryId, currency: 'EUR', plannedAmount: '100' });
      return { categoryId };
    },
    // ---- instance-administrator objects (only meaningful in the admin household)
    async member() {
      const token = await invite(H.adminForInvites ?? writer, 'MEMBER');
      const c = client();
      const mail = email('target');
      must(await c.post('/auth/register', { email: mail, password: PASSWORD, displayName: uniq('target'), inviteToken: token }), 'target');
      const membershipId = sql(`select m.id from household_memberships m join users u on u.id=m."userId" where u.email='${mail}'`);
      return { id: membershipId, email: mail, c };
    },
    async revokedMember() {
      const m = await make.member();
      must(await (H.adminForInvites ?? writer).c.post(`/members/${m.id}/revoke`, {}), 'revoke target');
      return m;
    },
    async inviteRow() {
      const i = await post('/invites', {});
      return { id: i.id, token: i.token };
    },
  };

  H.make = async (kind) => {
    const o = await make[kind]();
    keep(o);
    return o;
  };
  H.cat = cat;
  return H;
}

/** Walks a template and replaces markers. `override` = {index, H} resolves one marker in another household. */
export async function resolve(template, H, override = null) {
  const cache = new Map();
  const used = [];
  let index = 0;
  async function walk(v, path) {
    if (v && typeof v === 'object' && v.$ref) {
      const i = index++;
      const source = override && override.index === i ? override.H : H;
      const key = `${source.name}|${v.$ref}|${v.tag}`;
      if (!cache.has(key)) cache.set(key, await source.make(v.$ref));
      const value = cache.get(key)[v.field];
      if (value === undefined || value === null || value === '') throw new Error(`fixture ${v.$ref}.${v.field} is empty`);
      used.push({ index: i, kind: v.$ref, field: v.field, path, value, from: source.name });
      return value;
    }
    if (Array.isArray(v)) { const out = []; for (let i = 0; i < v.length; i++) out.push(await walk(v[i], `${path}[${i}]`)); return out; }
    if (v && typeof v === 'object') { const out = {}; for (const [k, x] of Object.entries(v)) out[k] = await walk(x, path ? `${path}.${k}` : k); return out; }
    return v;
  }
  const out = await walk(template, '');
  return { req: out, used };
}

export const countRefs = (v) =>
  v && typeof v === 'object' ? (v.$ref ? 1 : Object.values(v).reduce((n, x) => n + countRefs(x), 0)) : 0;

export function buildUrl(req) {
  const path = Array.isArray(req.path) ? req.path.join('') : req.path;
  const q = req.query ? '?' + new URLSearchParams(req.query).toString() : '';
  return path + q;
}

export const send = (c, req) => c.raw(req.method, buildUrl(req), req.body);
