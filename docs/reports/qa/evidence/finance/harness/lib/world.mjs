// "World": one household. Every operation calls the HTTP API and, only when the API
// accepts it, records the same fact in the independent oracle (Book).
import { createHash } from 'node:crypto';
import { D, S, R, cycleOf, closingIn, dueFor, ymd, parts, splitCents, createClient, PASSWORD, addYm, sum } from './base.mjs';
import { Book } from './oracle.mjs';

export class World {
  constructor(base, key, book) {
    this.base = base;
    this.key = key;
    this.api = createClient(base);
    this.book = book;
    this.n = 0;
    this.log = [];
  }

  /** logical fingerprint: no server ids, so the same seed must give the same hash */
  note(...a) { this.log.push(a.map((x) => (typeof x === 'bigint' ? S(x) : x)).join('|')); }
  fingerprint() { return createHash('sha256').update(this.log.join('\n')).digest('hex'); }
  k(prefix) { this.n += 1; return `${prefix}${this.n}`; }

  async register({ email, baseCurrency, name }) {
    this.email = email;
    const me = await this.api.ok('POST', '/auth/register', { email, password: PASSWORD, displayName: name, householdName: `QA ${this.key}`, baseCurrency });
    this.householdId = me.household.id;
    this.userId = me.user.id;
    this.book = new Book(baseCurrency);
    await this.loadCategories();
    const people = await this.api.ok('GET', '/people');
    const mine = people.find((p) => p.isMe);
    if (mine) this.book.people.set('me', mine.id);
    this.note('register', baseCurrency);
    return me;
  }

  async login(email) {
    this.email = email;
    const me = await this.api.ok('POST', '/auth/login', { email, password: PASSWORD });
    this.householdId = me.household.id;
    return me;
  }

  async loadCategories() {
    const flat = await this.api.ok('GET', '/categories/flat');
    for (const c of flat) this.book.cats.set(c.path, { id: c.id, name: c.name, type: c.type });
  }
  cat(path) { const c = this.book.cats.get(path); if (!c) throw new Error(`no category ${path}`); return c.id; }
  acc(k) { return this.book.accounts.get(k); }

  async person(key, displayName, relationship) {
    const r = await this.api.ok('POST', '/people', { displayName, relationship });
    this.book.people.set(key, r.id);
    this.note('person', key);
  }

  async account(key, { name, kind = 'ASSET', type = 'CHECKING', currency, opening = '0', openingDate = '2021-12-01', holder, country, institution }) {
    const body = { name, kind, type, currency, openingBalance: opening, openingBalanceDate: openingDate };
    if (holder) body.holderPersonId = this.book.people.get(holder);
    if (country) body.country = country;
    if (institution) body.institutionName = institution;
    const r = await this.api.ok('POST', '/accounts', body);
    this.book.accounts.set(key, { key, id: r.id, name, kind, type, currency, opening: D(opening), openingDate, holder: holder ?? null, status: 'ACTIVE' });
    this.note('account', key, currency, opening);
    return r.id;
  }

  async card(key, { name, currency, closingDay, dueDay, limit, holder, payFrom }) {
    const body = { name, currency, closingDay, dueDay };
    if (limit) body.creditLimit = limit;
    if (holder) body.holderPersonId = this.book.people.get(holder);
    if (payFrom) body.paymentAccountId = this.acc(payFrom).id;
    const r = await this.api.ok('POST', '/cards', body);
    const accountKey = `${key}:acct`;
    this.book.accounts.set(accountKey, { key: accountKey, id: r.accountId, name, kind: 'LIABILITY', type: 'CREDIT_CARD', currency, opening: 0n, openingDate: '2026-11-26', holder: holder ?? null, status: 'ACTIVE' });
    this.book.cards.set(key, { key, id: r.id, accountKey, closingDay, dueDay, currency, limit: limit ? D(limit) : null, status: 'ACTIVE' });
    this.note('card', key, currency, closingDay, dueDay);
  }

  async benefit(key, { name, currency, opening = '0', openingDate = '2021-12-01', holder, expected, day }) {
    const body = { name, currency, openingBalance: opening, openingBalanceDate: openingDate, issuerName: 'Emissor Ficticio', lastFour: '0000' };
    if (holder) body.holderPersonId = this.book.people.get(holder);
    if (expected) { body.expectedTopUpAmount = expected; body.expectedTopUpDay = day; }
    const r = await this.api.ok('POST', '/benefit-cards', body);
    this.book.accounts.set(key, { key, id: r.id, name, kind: 'ASSET', type: 'MEAL_BENEFIT', currency, opening: D(opening), openingDate, holder: holder ?? null, status: 'ACTIVE' });
    this.note('benefit', key, currency, opening);
  }

  // ------------------------------------------------------------ movements
  async expense({ acc, card, cat, amount, date, desc }) {
    const key = this.k('t');
    desc ??= `g${this.n} despesa`;
    const currency = card ? this.book.cards.get(card).currency : this.acc(acc).currency;
    const body = { categoryId: this.cat(cat), amount, currency, date, description: desc };
    if (card) body.cardId = this.book.cards.get(card).id; else body.accountId = this.acc(acc).id;
    const r = await this.api.ok('POST', '/transactions/expense', body);
    const accKey = card ? this.book.cards.get(card).accountKey : acc;
    const viaCard = card ?? [...this.book.cards.values()].find((c) => c.accountKey === acc)?.key;
    const statement = viaCard ? { card: viaCard, closing: cycleOf(date, this.book.cards.get(viaCard).closingDay) } : null;
    this.book.addTx({ key, id: r.id, kind: 'EXPENSE', date, desc, cur: currency, lines: [{ acc: accKey, amt: -D(amount) }], cat: { cat, amt: D(amount) }, statement });
    this.note('expense', accKey, cat, amount, date);
    return key;
  }

  async income({ acc, cat, amount, date, desc }) {
    const key = this.k('t');
    desc ??= `g${this.n} receita`;
    const currency = this.acc(acc).currency;
    const r = await this.api.ok('POST', '/transactions/income', { accountId: this.acc(acc).id, categoryId: this.cat(cat), amount, currency, date, description: desc });
    const viaCard = [...this.book.cards.values()].find((c) => c.accountKey === acc)?.key;
    const statement = viaCard ? { card: viaCard, closing: cycleOf(date, this.book.cards.get(viaCard).closingDay) } : null;
    this.book.addTx({ key, id: r.id, kind: 'INCOME', date, desc, cur: currency, lines: [{ acc, amt: D(amount) }], cat: { cat, amt: -D(amount) }, statement });
    this.note('income', acc, cat, amount, date);
    return key;
  }

  transferBody({ from, to, amount, received, rate, fee, feeCat, date, desc }) {
    const a = this.acc(from), b = this.acc(to);
    const body = { fromAccountId: a.id, toAccountId: b.id, amount, currency: a.currency, date, description: desc };
    if (a.currency !== b.currency) { body.receivedAmount = received; body.receivedCurrency = b.currency; if (rate) body.exchangeRate = rate; }
    if (fee) { body.feeAmount = fee; body.feeCategoryId = this.cat(feeCat); }
    return body;
  }

  async transfer(o) {
    const key = this.k('t');
    o.desc ??= `g${this.n} transferencia`;
    const r = await this.api.ok('POST', '/transactions/transfer', this.transferBody(o));
    const a = this.acc(o.from), b = this.acc(o.to);
    const cross = a.currency !== b.currency;
    this.book.addTx({
      key, id: r.id, kind: 'TRANSFER', date: o.date, desc: o.desc, cur: a.currency,
      lines: [{ acc: o.from, amt: -D(o.amount) }, { acc: o.to, amt: D(cross ? o.received : o.amount) }, ...(o.fee ? [{ acc: o.from, amt: -D(o.fee) }] : [])],
      cat: o.fee ? { cat: o.feeCat, amt: D(o.fee) } : null, feeFrom: o.from, statement: null,
      sent: D(o.amount), received: D(cross ? o.received : o.amount), from: o.from, to: o.to,
    });
    this.note('transfer', o.from, o.to, o.amount, o.received ?? '', o.fee ?? '', o.date);
    return key;
  }

  /** statement: closing date of the wanted statement, or undefined (server picks). */
  paymentTarget(cardKey, date, statementClosing) {
    const card = this.book.cards.get(cardKey);
    const list = this.book.cardStatements(cardKey);
    const oldest = list.find((s) => s.outstanding > 0n);
    const target = statementClosing ? list.find((s) => s.closing === statementClosing) : oldest;
    let closing = target?.closing;
    if (!closing) {
      // ADR-0021: advance goes to the last cycle already closed on the payment date.
      const current = cycleOf(date, card.closingDay);
      const [y, m] = parts(current);
      closing = ymd(y, m - 1, card.closingDay);
    }
    return { target, oldest, closing, outstanding: target?.outstanding ?? 0n };
  }

  async statementId(cardKey, closing) {
    const list = await this.api.ok('GET', `/cards/${this.book.cards.get(cardKey).id}/statements`);
    return list.find((s) => s.closingDate === closing)?.id;
  }

  async pay({ card, from, amount, date, statement, allowExcess, idem }) {
    const key = this.k('t');
    const c = this.book.cards.get(card);
    const { closing } = this.paymentTarget(card, date, statement);
    const body = { cardId: c.id, fromAccountId: this.acc(from).id, amount, date };
    if (statement) body.statementId = await this.statementId(card, statement);
    if (allowExcess) { body.allowExcess = true; body.idempotencyKey = idem ?? `qa-${this.key}-pay-${this.n}-key`; }
    const r = await this.api.ok('POST', '/transactions/card-payment', body);
    this.book.addTx({
      key, id: r.id, kind: 'CARD_PAYMENT', date, desc: `Pagamento de fatura — ${this.acc(c.accountKey).name}`, cur: c.currency,
      lines: [{ acc: c.accountKey, amt: D(amount) }, { acc: from, amt: -D(amount) }], cat: null, statement: { card, closing },
    });
    this.note('pay', card, from, amount, date, closing);
    return key;
  }

  async cardRefund({ card, cat, amount, date, purchase }) {
    const key = this.k('t');
    const c = this.book.cards.get(card);
    const desc = `g${this.n} devolucao cartao`;
    const body = { cardId: c.id, categoryId: this.cat(cat), amount, date, description: desc, idempotencyKey: `qa-${this.key}-cr-${this.n}-key` };
    let linkAmt = 0n;
    if (purchase) {
      body.purchaseTransactionId = await this.resolveId(purchase);
      const e = this.book.eligible(purchase);
      linkAmt = e < D(amount) ? e : D(amount);
    }
    const r = await this.api.ok('POST', '/transactions/card-refund', body);
    this.book.addTx({ key, id: r.id, kind: 'INCOME', date, desc, cur: c.currency, lines: [{ acc: c.accountKey, amt: D(amount) }], cat: { cat, amt: -D(amount) }, statement: { card, closing: cycleOf(date, c.closingDay) } });
    if (purchase) {
      const detail = await this.api.ok('GET', `/transactions/${r.id}/refunds`);
      this.book.links.push({ id: detail.links[0].id, credit: key, expense: purchase, amount: linkAmt, active: true });
    }
    this.note('cardRefund', card, amount, date, purchase ?? '');
    return key;
  }

  async installments({ card, cat, total, count, date, firstStatementMonth, desc }) {
    const c = this.book.cards.get(card);
    const planKey = this.k('plan');
    desc ??= `g${this.n} compra parcelada`;
    const body = { cardId: c.id, categoryId: this.cat(cat), totalAmount: total, installmentCount: count, currency: c.currency, purchaseDate: date, description: desc };
    if (firstStatementMonth) body.firstStatementMonth = firstStatementMonth;
    const r = await this.api.ok('POST', '/transactions/installment-purchase', body);
    const first = firstStatementMonth ?? cycleOf(date, c.closingDay).slice(0, 7);
    const amounts = splitCents(D(total), count);
    const keys = [];
    for (let i = 0; i < count; i++) {
      const closing = closingIn(addYm(first, i), c.closingDay);
      const due = dueFor(closing, c.closingDay, c.dueDay);
      const key = `${planKey}.${i + 1}`;
      this.book.addTx({
        key, id: null, kind: 'EXPENSE', date: due, desc: `${desc} (${i + 1}/${count})`, cur: c.currency,
        lines: [{ acc: c.accountKey, amt: -amounts[i] }], cat: { cat, amt: amounts[i] }, statement: { card, closing },
        plan: planKey, seqInPlan: i + 1, planCount: count, purchaseDate: date, planDesc: desc, planId: r.planId,
      });
      keys.push(key);
    }
    this.note('installments', card, total, count, date, firstStatementMonth ?? '');
    return keys;
  }

  /** Installment transaction ids are not returned by the creation call: resolve by description. */
  async resolveId(txKey) {
    const t = this.book.txs.get(txKey);
    if (t.id) return t.id;
    const r = await this.api.ok('GET', `/transactions?search=${encodeURIComponent(t.desc)}&from=${t.date}&to=${t.date}&limit=200`);
    const found = r.items.find((x) => x.description === t.desc);
    if (!found) throw new Error(`installment transaction not found: ${t.desc} ${t.date}`);
    t.id = found.id;
    return t.id;
  }

  async cancel(txKey, reason = 'registado por engano (QA)') {
    const id = await this.resolveId(txKey);
    await this.api.ok('DELETE', `/transactions/${id}`, { reason });
    this.book.cancel(txKey);
    this.note('cancel', txKey);
  }

  async recategorize(txKey, cat) {
    const id = await this.resolveId(txKey);
    await this.api.ok('PATCH', `/transactions/${id}/category`, { categoryId: this.cat(cat) });
    this.book.txs.get(txKey).cat.cat = cat;
    this.note('recategorize', txKey, cat);
  }

  async link(creditKey, allocations) {
    const cid = await this.resolveId(creditKey);
    const body = { creditTransactionId: cid, allocations: [] };
    for (const [e, amount] of allocations) body.allocations.push({ expenseTransactionId: await this.resolveId(e), amount });
    const r = await this.api.ok('POST', '/refunds/links', body);
    allocations.forEach(([e, amount], i) => this.book.links.push({ id: r.linkIds[i], credit: creditKey, expense: e, amount: D(amount), active: true }));
    this.note('link', creditKey, JSON.stringify(allocations));
    return r.linkIds;
  }

  async unlink(linkId) {
    await this.api.ok('POST', `/refunds/links/${linkId}/unlink`, { reason: 'engano QA' });
    this.book.links.find((l) => l.id === linkId).active = false;
    this.note('unlink', this.book.links.findIndex((l) => l.id === linkId));
  }

  // ------------------------------------------------------------ benefit cards
  async topUp(cardKey, amount, date) {
    const key = this.k('t');
    const a = this.acc(cardKey);
    const desc = `g${this.n} carregamento`;
    const r = await this.api.ok('POST', `/benefit-cards/${a.id}/top-ups`, { amount, date, description: desc, idempotencyKey: `qa-${this.key}-tu-${this.n}-key` });
    this.book.addTx({ key, id: r.id, kind: 'BENEFIT_LOAD', date, desc, cur: a.currency, lines: [{ acc: cardKey, amt: D(amount) }], cat: { cat: '__benefit__', amt: -D(amount) }, statement: null });
    this.note('topup', cardKey, amount, date);
    return key;
  }

  async purchase(cardKey, { amount, date, cat, other }) {
    const key = this.k('t');
    const a = this.acc(cardKey);
    const desc = `g${this.n} compra beneficio`;
    const body = { amount, date, description: desc, categoryId: this.cat(cat), idempotencyKey: `qa-${this.key}-pu-${this.n}-key` };
    if (other) body.otherPayment = { accountId: this.acc(other.acc).id, amount: other.amount };
    const r = await this.api.ok('POST', `/benefit-cards/${a.id}/purchases`, body);
    const cardPart = D(amount) - (other ? D(other.amount) : 0n);
    this.book.addTx({ key, id: r.id, kind: 'EXPENSE', date, desc, cur: a.currency, lines: [{ acc: cardKey, amt: -cardPart }, ...(other ? [{ acc: other.acc, amt: -D(other.amount) }] : [])], cat: { cat, amt: D(amount) }, statement: null, benefit: cardKey });
    this.note('purchase', cardKey, amount, date, other?.amount ?? '');
    return key;
  }

  async reverse(purchaseKey, amount, date) {
    const key = this.k('t');
    const p = this.book.txs.get(purchaseKey);
    const a = this.acc(p.benefit);
    const desc = `g${this.n} estorno`;
    const r = await this.api.ok('POST', `/benefit-cards/${a.id}/purchases/${p.id}/reversals`, { amount, date, description: desc, idempotencyKey: `qa-${this.key}-rv-${this.n}-key` });
    this.book.addTx({ key, id: r.id, kind: 'EXPENSE', date, desc, cur: a.currency, lines: [{ acc: p.benefit, amt: D(amount) }], cat: { cat: p.cat.cat, amt: -D(amount) }, statement: null, reversalOf: purchaseKey });
    this.note('reverse', purchaseKey, amount, date);
    return key;
  }

  // ------------------------------------------------------------ archive
  async setArchived(accountKey, archived) {
    const a = this.acc(accountKey);
    const card = [...this.book.cards.values()].find((c) => c.accountKey === accountKey);
    const verb = archived ? 'archive' : 'reactivate';
    const path = card ? `/cards/${card.id}/${verb}` : a.type === 'MEAL_BENEFIT' ? `/benefit-cards/${a.id}/${verb}` : `/accounts/${a.id}/${verb}`;
    await this.api.ok('POST', path);
    a.status = archived ? 'ARCHIVED' : 'ACTIVE';
    if (card) card.status = a.status;
    this.note(verb, accountKey);
  }

  // ------------------------------------------------------------ planning data
  async rate(from, to, rate, date, source = 'taxa ficticia QA') {
    await this.api.ok('POST', '/exchange-rates', { fromCurrency: from, toCurrency: to, rate, referenceDate: date, source });
    if (to === this.book.baseCurrency) this.book.rates.push({ from, to, rate: R(rate), text: rate, date, seq: this.book.rates.length });
    this.note('rate', from, to, rate, date);
  }

  async budget(ym, cat, currency, amount) {
    await this.api.ok('PUT', '/budgets/limits', { month: `${ym}-01`, categoryId: this.cat(cat), currency, plannedAmount: amount });
    this.book.budgets.set(`${ym}|${cat}|${currency}`, D(amount));
    this.note('budget', ym, cat, currency, amount);
  }

  async manualEvent(o) {
    const key = this.k('m');
    const body = { title: `g${this.n} ${o.title}`, startDate: o.startDate };
    for (const f of ['frequency', 'endDate', 'amount', 'currency', 'amountIsEstimate', 'kind']) if (o[f] !== undefined) body[f] = o[f];
    const r = await this.api.ok('POST', '/calendar/events', body);
    this.book.manual.set(key, { key, id: r.id, ...body, overrides: {} });
    this.note('manual', o.startDate, o.frequency ?? '', o.amount ?? '', o.currency ?? '');
    return key;
  }

  async occurrence(key, nominal, patch) {
    const e = this.book.manual.get(key);
    await this.api.ok('PUT', `/calendar/events/${e.id}/occurrences/${nominal}`, patch);
    e.overrides[nominal] = { ...(e.overrides[nominal] ?? {}), ...patch };
    this.note('occurrence', key, nominal, JSON.stringify(patch));
  }
}
