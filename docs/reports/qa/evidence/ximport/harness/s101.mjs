// Attack scenarios not covered by the claims.
import { world, client, csv, balance, ledger, must, log, short, sql, PASSWORD } from './lib.mjs';
const FILE = csv(['2026-10-02;LOJA UM;-10.00', '2026-10-02;LOJA UM;-10.00', '2026-10-05;LOJA DOIS;-20.50']);
const sel = (w, p, extra = {}) => p.records.map((r) => ({ recordId: r.id, categoryId: r.amount.startsWith('-') ? w.exp : w.inc, ...extra }));

log('--- 1. two members of one household, same file, two sessions, parallel confirm (10 rounds)');
{
  let bad = 0; const seen = {};
  const owner = await world('s1');
  for (let i = 0; i < 10; i++) {
    const acc = await owner.account(`Conta ${i}`);
    const inv = must(await owner.c.post('/invites', {}), [200, 201, 403]);
    let member = client();
    if (inv?.token) {
      must(await member.post('/auth/register', { email: `m${Date.now()}${i}@exemplo.local`, password: PASSWORD, displayName: 'Membro', inviteToken: inv.token }));
    } else { member = client(); must(await member.post('/auth/login', { email: owner.email, password: PASSWORD }), [200]); seen.secondSessionSameUser = true; }
    const a = await owner.preview(FILE, acc); const b = must(await member.post('/imports', { accountId: acc, filename: 'x.csv', content: FILE, mapping: { date: 'Date', description: 'Description', amount: 'Amount', dateFormat: 'ISO', decimalSeparator: '.' } }));
    const rs = await Promise.all([owner.confirm(a.batchId, sel(owner, a)), member.post(`/imports/${b.batchId}/confirm`, { selections: sel(owner, b) })]);
    const bal = balance(acc);
    if (bal[0] !== '-40.50' || bal[1] !== '3') { bad++; log(bal, rs.map((r) => r.text)); }
  }
  log(`   wrong final state ${bad}/10 (expected -40.50 / 3 movements)`, seen);
}
log('--- 1b. same, but both previews were taken when the rows were already "Duplicado" (UI sends separateMovement)');
{
  const w = await world('s1b');
  const first = await w.preview(csv(['2026-10-02;LOJA UM;-10.00'])); must(await w.confirm(first.batchId, sel(w, first)));
  const f2 = csv(['2026-10-02;LOJA UM;-10.00', '2026-10-02;LOJA UM;-10.00']);
  const a = await w.preview(f2); const b = await w.preview(f2);
  for (const p of [a, b]) must(await w.confirm(p.batchId, [{ recordId: p.records[1].id, categoryId: w.exp, separateMovement: true }]));
  log('   two tabs each tick the 2nd coffee ->', balance(w.bank), '(truth: -20.00 / 2)');
}
log('--- 2. six households import the same file concurrently');
{
  const ws = []; for (let i = 0; i < 6; i++) ws.push(await world('s2'));
  const ps = await Promise.all(ws.map((w) => w.preview(FILE)));
  await Promise.all(ws.map((w, i) => w.confirm(ps[i].batchId, sel(w, ps[i]))));
  log('   balances', ws.map((w) => balance(w.bank).join('/')).join(' '), 'previews', [...new Set(ps.map((p) => p.records.map((r) => r.verdict).join()))]);
  log('--- 9. references to records of other batches / households');
  const [x, y] = ws;
  const f9 = csv(['2026-11-01;NOVA A;-1.00']);
  const a = await x.preview(f9); const b = await x.preview(csv(['2026-11-02;NOVA B;-2.00'])); const foreign = await y.preview(f9);
  const before = balance(x.bank).join('/');
  log('   record of another batch, same household', must(await x.confirm(a.batchId, [{ recordId: b.records[0].id, categoryId: x.exp }])), 'balance unchanged:', before === balance(x.bank).join('/'));
  log('   record of another household', must(await x.confirm((await x.preview(csv(['2026-11-03;NOVA C;-3.00']))).batchId, [{ recordId: foreign.records[0].id, categoryId: x.exp }])));
  log('   foreign batch id', (await x.confirm(foreign.batchId, [])).status, 'foreign preview', (await x.c.get(`/imports/${foreign.batchId}/preview`)).status);
  const yTx = sql(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${y.bank}' limit 1`)[0][0];
  const g = await x.preview(csv(['2026-10-02;LINK ALHEIO;-10.00']));
  log('   link to foreign transaction', (await x.confirm(g.batchId, [{ recordId: g.records[0].id, linkToTransactionId: yTx }])).json);
  const h = await x.preview(csv(['2026-11-05;CAT ALHEIA;-4.00']));
  log('   foreign category', (await x.confirm(h.batchId, [{ recordId: h.records[0].id, categoryId: y.exp }])).json.errors?.map((e) => e.message));
  const i2 = await x.preview(csv(['2026-11-06;REPETIDO;-4.00']));
  log('   same recordId twice in one request', (await x.confirm(i2.batchId, [{ recordId: i2.records[0].id, categoryId: x.exp }, { recordId: i2.records[0].id, categoryId: x.exp }])).json);
  log('   confirm again a CONFIRMED batch', (await x.confirm(i2.batchId, [])).status);
}
log('--- 6. card payment: import, cancel, reimport; and retry of the old batch');
{
  const w = await world('s6'); const card = await w.card();
  must(await w.c.post('/transactions/expense', { cardId: card.id, categoryId: w.exp, amount: '250.00', currency: 'EUR', date: '2026-10-10', description: 'COMPRA' }));
  const st = async () => must(await w.c.get(`/cards/${card.id}/statements`)).map((s) => `${s.closingDate} total ${s.total ?? s.totalAmount} paid ${s.paidAmount} out ${s.outstanding}`);
  const f = csv(['2026-10-28;PAGAMENTO QA;100.00']);
  const sid = must(await w.c.get(`/cards/${card.id}/statements`))[0].id;
  const pick = (p) => [{ recordId: p.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }];
  const a = await w.preview(f, card.accountId); must(await w.confirm(a.batchId, pick(a)));
  const tid = sql(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${card.accountId}' and t.kind='CARD_PAYMENT'`)[0][0];
  log('   paid', await st(), balance(w.bank));
  must(await w.c.del(`/transactions/${tid}`, { reason: 'engano QA' }), [200, 204]);
  log('   cancelled', await st(), balance(w.bank));
  log('   retry OLD batch', (await w.confirm(a.batchId, pick(a))).status);
  const b = await w.preview(f, card.accountId);
  log('   reload: verdict', b.records[0].verdict);
  log('   reimport', must(await w.confirm(b.batchId, pick(b))), await st(), balance(w.bank));
}
log('--- 7. transfer pairing, reimport both, cancel the transfer, reimport both');
{
  const w = await world('s7'); const sav = await w.account('Poupanca QA', 'SAVINGS');
  const f1 = csv(['2026-10-02;TRF PARA POUPANCA;-300.00']); const f2 = csv(['2026-10-03;TRF RECEBIDA;300.00']);
  for (const [f, acc] of [[f1, w.bank], [f2, sav]]) { const p = await w.preview(f, acc); must(await w.confirm(p.batchId, sel(w, p))); }
  const cand = must(await w.c.get('/transfers/candidates?from=2026-09-01&to=2026-11-26')).candidates[0];
  const t = must(await w.c.post('/transfers/pair', { debitTransactionId: cand.debit.transactionId, creditTransactionId: cand.credit.transactionId }));
  const both = async () => [(await w.preview(f1, w.bank)).records[0].verdict, (await w.preview(f2, sav)).records[0].verdict];
  log('   paired: reimport verdicts', await both(), balance(w.bank), balance(sav));
  must(await w.c.del(`/transactions/${t.transferId}`, { reason: 'engano QA' }), [200, 204]);
  log('   transfer cancelled: balances', balance(w.bank), balance(sav), 'verdicts', await both());
}
log('--- 8. reimport after category / rule change');
{
  const w = await world('s8'); const p = await w.preview(FILE); must(await w.confirm(p.batchId, sel(w, p)));
  const tx = sql(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${w.bank}' order by t.date limit 1`)[0][0];
  const cat2 = w.cats.filter((c) => c.type === 'EXPENSE' && c.parentId).find((c) => c.id !== w.exp)?.id;
  if (cat2) must(await w.c.patch(`/transactions/${tx}/category`, { categoryId: cat2 }), [200, 204]);
  await w.rule('LOJA', cat2 ?? w.exp);
  const q = await w.preview(FILE);
  log('   verdicts after recategorise + new rule', q.records.map((r) => r.verdict));
  log('   API confirm all without flag', must(await w.confirm(q.batchId, sel(w, q))), balance(w.bank));
}
log('--- 3. same movement, description exported differently (mojibake / replacement chars)');
{
  const w = await world('s3');
  const a = await w.preview(csv(['2026-10-02;PADARIA SÃO JOÃO CAFÉ;-4.20'])); must(await w.confirm(a.batchId, sel(w, a)));
  for (const [label, d] of [['mojibake', Buffer.from('PADARIA SÃO JOÃO CAFÉ', 'utf8').toString('latin1')], ['U+FFFD', 'PADARIA S�O JO�O CAF�'], ['truncated', 'PADARIA SAO JOAO CAF']]) {
    const p = await w.preview(csv([`2026-10-02;${d};-4.20`]));
    log(`   ${label}: verdict ${p.records[0].verdict} (UI preselects only NEW)`);
  }
}
log('--- 10. same amount written differently (-2.5 vs -2.50): second identical purchase');
{
  const w = await world('s10');
  const a = await w.preview(csv(['2026-10-02;CAFE;-2.5'])); must(await w.confirm(a.batchId, sel(w, a)));
  const b = await w.preview(csv(['2026-10-02;CAFE;-2.50', '2026-10-02;CAFE;-2.50']));
  log('   preview', b.records.map((r) => r.verdict));
  log('   what the screen sends if the user ticks line 1 (PROBABLE => no flag):', must(await w.confirm(b.batchId, [{ recordId: b.records[0].id, categoryId: w.exp }])), balance(w.bank));
}
