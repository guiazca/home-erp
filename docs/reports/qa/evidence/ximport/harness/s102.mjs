import { world, client, csv, balance, ledger, must, log, short, sql, PASSWORD, MAP } from './lib.mjs';
log('--- 1c. two real members (invite), same file, parallel confirm, 10 rounds');
{
  const adminEmail = sql(`select email from users order by "createdAt" limit 1`)[0][0];
  const admin = client(); must(await admin.post('/auth/login', { email: adminEmail, password: PASSWORD }), [200]);
  const invite = must(await admin.post('/invites', {}));
  const member = client(); must(await member.post('/auth/register', { email: `membro-${Date.now()}@exemplo.local`, password: PASSWORD, displayName: 'Membro QA', inviteToken: invite.token }));
  const cats = must(await admin.get('/categories/flat')); const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
  const FILE = csv(['2026-10-02;LOJA UM;-10.00', '2026-10-02;LOJA UM;-10.00', '2026-10-05;LOJA DOIS;-20.50']);
  let bad = 0;
  for (let i = 0; i < 10; i++) {
    const acc = must(await admin.post('/accounts', { name: `Comum ${Date.now()}-${i}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
    const pre = await Promise.all([admin, member].map(async (c) => must(await c.post('/imports', { accountId: acc, filename: 'f.csv', content: FILE, mapping: MAP }))));
    await Promise.all([admin, member].map((c, k) => c.post(`/imports/${pre[k].batchId}/confirm`, { selections: pre[k].records.map((r) => ({ recordId: r.id, categoryId: exp })) })));
    if (balance(acc).join('/') !== '-40.50/3') bad++;
  }
  log(`   wrong final state ${bad}/10 (expected -40.50/3)`);
}
log('--- 4. UTF-16 file sent as the screen would decode it (UTF-8 strict, else windows-1252)');
{
  const w = await world('s4');
  const text = 'Date;Description;Amount\r\n2026-10-02;CAFÉ QA;-2.50\r\n';
  const decode = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); } };
  for (const [label, buf] of [['UTF-16LE+BOM', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])], ['UTF-16BE+BOM', Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(text, 'utf16le').swap16()])]]) {
    const r = await w.upload(decode(buf));
    log(`   ${label}: HTTP ${r.status} ${(r.json?.detail ?? '').slice(0, 160).replace(/\n/g, ' ')}`);
  }
}
log('--- 11. one of two identical movements cancelled, then reimport');
{
  const w = await world('s11'); const f = csv(['2026-10-02;CAFE;-2.50', '2026-10-02;CAFE;-2.50']);
  const p = await w.preview(f); must(await w.confirm(p.batchId, p.records.map((r) => ({ recordId: r.id, categoryId: w.exp }))));
  const one = sql(`select t.id from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${w.bank}' limit 1`)[0][0];
  must(await w.c.del(`/transactions/${one}`, { reason: 'engano QA' }), [200, 204]);
  const q = await w.preview(f);
  log('   verdicts', q.records.map((r) => r.verdict), 'api no flag', must(await w.confirm(q.batchId, q.records.map((r) => ({ recordId: r.id, categoryId: w.exp })))), balance(w.bank), '(truth -5.00/2)');
}
log('--- 12. recurring same amount on another day within 3 days (weekly overlapping export)');
{
  const w = await world('s12');
  const a = await w.preview(csv(['2026-10-05;PADARIA QA;-1.20'])); must(await w.confirm(a.batchId, [{ recordId: a.records[0].id, categoryId: w.exp }]));
  const b = await w.preview(csv(['2026-10-05;PADARIA QA;-1.20', '2026-10-06;PADARIA QA;-1.20', '2026-10-08;PADARIA QA;-1.20']));
  log('   ', b.records.map((r) => [r.date, r.verdict]), 'only NEW rows are ever preselected by the screen');
}
log('--- 13. card line imported as REFUND, then paired with the bank debit, then card file reloaded and "Payment" chosen');
{
  const w = await world('s13'); const card = await w.card();
  must(await w.c.post('/transactions/expense', { cardId: card.id, categoryId: w.exp, amount: '250.00', currency: 'EUR', date: '2026-10-10', description: 'COMPRA' }));
  const bf = csv(['2026-10-28;DEBITO CARTAO;-100.00']); const cf = csv(['2026-10-28;CREDITO QA;100.00']);
  const b = await w.preview(bf); must(await w.confirm(b.batchId, [{ recordId: b.records[0].id, categoryId: w.exp }]));
  const c = await w.preview(cf, card.accountId); must(await w.confirm(c.batchId, [{ recordId: c.records[0].id, cardLine: 'REFUND', categoryId: w.inc }]));
  const cand = must(await w.c.get('/transfers/candidates?from=2026-09-01&to=2026-11-26')).candidates[0];
  must(await w.c.post('/transfers/pair', { debitTransactionId: cand.debit.transactionId, creditTransactionId: cand.credit.transactionId, statementId: cand.cardPayment.suggestedStatementId }));
  const again = await w.preview(cf, card.accountId);
  log('   after pairing: bank', balance(w.bank), 'card file verdict', again.records[0].verdict);
  const sid = must(await w.c.get(`/cards/${card.id}/statements`))[0].id;
  log('   choose PAYMENT again', must(await w.confirm(again.batchId, [{ recordId: again.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }])), balance(w.bank), '(truth -100.00/1)');
}
log('--- 14. same card payment line, second time chosen as REFUND (guard of the generic path)');
{
  const w = await world('s14'); const card = await w.card();
  must(await w.c.post('/transactions/expense', { cardId: card.id, categoryId: w.exp, amount: '250.00', currency: 'EUR', date: '2026-10-10', description: 'COMPRA' }));
  const cf = csv(['2026-10-28;CREDITO QA;100.00']); const sid = must(await w.c.get(`/cards/${card.id}/statements`))[0].id;
  const a = await w.preview(cf, card.accountId); must(await w.confirm(a.batchId, [{ recordId: a.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }]));
  const b = await w.preview(cf, card.accountId);
  log('   as REFUND, no flag', must(await w.confirm(b.batchId, [{ recordId: b.records[0].id, cardLine: 'REFUND', categoryId: w.inc }])));
}
log('--- 15. cross-encoding after benefit-style corrupted decode (see IMP-021)');
{
  const w = await world('s15'); const v = await w.account('Vale API', 'CHECKING');
  const card = must(await w.c.post('/benefit-cards', { name: 'Vale QA', currency: 'EUR' }));
  const bad = new TextDecoder('utf-8').decode(Buffer.from('2026-10-02;PADARIA SÃO JOÃO CAFÉ;-4.20', 'latin1'));
  must(await w.c.post(`/benefit-cards/${card.id}/top-ups`, { amount: '50.00', date: '2026-10-01', idempotencyKey: `qa-topup-${Date.now()}` }), [200, 201, 400]);
  const a = await w.preview(csv([bad]), card.id); log('   first (Windows-1252 via benefit screen)', must(await w.confirm(a.batchId, [{ recordId: a.records[0].id, categoryId: w.exp }])));
  const b = await w.preview(csv(['2026-10-02;PADARIA SÃO JOÃO CAFÉ;-4.20']), card.id);
  log('   same line exported as UTF-8: verdict', b.records[0].verdict, b.records[0].duplicateReason, '| confirm without flag:', must(await w.confirm(b.batchId, [{ recordId: b.records[0].id, categoryId: w.exp }])), ledger(card.id).filter((x) => x[0] === 'EXPENSE').length, 'purchases (truth 1)');
}
