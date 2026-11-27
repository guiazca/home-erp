// Independent invariant oracle: only SQL + BigInt arithmetic in micro units. Card carry rule taken from ADR-0021 text.
import { sql, sqlMany } from './lib.mjs';

export const micro = (s) => { const neg = s.startsWith('-'); const [i, f = ''] = s.replace('-', '').split('.'); const v = BigInt(i) * 1000000n + BigInt((f + '000000').slice(0, 6)); return neg ? -v : v; };
const max0 = (v) => (v > 0n ? v : 0n);

export function invariants(db, hh) {
  const out = [];
  const W = (alias) => (hh ? ` and ${alias}."householdId"='${hh}'` : '');
  const queued = [];
  const bad = (label, q) => queued.push([label, q]);

  bad('unbalanced transaction per currency', `select "transactionId", currency, sum(amount) from postings p join transactions t on t.id=p."transactionId" where true ${W('t')} group by 1,2 having sum(amount)<>0`);
  bad('transaction with fewer than 2 postings', `select t.id from transactions t left join postings p on p."transactionId"=t.id where true ${W('t')} group by t.id having count(p.id)<2`);
  bad('transaction.created audit not exactly once', `select t.id, count(a.id) from transactions t left join audit_events a on a."entityId"=t.id and a.action like 'transaction.created.%' where true ${W('t')} group by t.id having count(a.id)<>1`);
  bad('cancelled without exactly one cancel audit+revision', `select t.id, (select count(*) from audit_events a where a."entityId"=t.id and a.action='transaction.cancelled') a, (select count(*) from transaction_revisions r where r."transactionId"=t.id and r."previousState"->>'status' is not null) r from transactions t where status='CANCELLED' ${W('t')} and ((select count(*) from audit_events a where a."entityId"=t.id and a.action='transaction.cancelled')<>1 or (select count(*) from transaction_revisions r where r."transactionId"=t.id and r."previousState"->>'status' is not null)<>1)`);
  bad('cancel audit on non-cancelled', `select t.id from transactions t join audit_events a on a."entityId"=t.id and a.action='transaction.cancelled' where status<>'CANCELLED' ${W('t')}`);
  bad('orphan creation audit', `select a."entityId" from audit_events a where a.action like 'transaction.created.%' ${W('a')} and not exists(select 1 from transactions t where t.id=a."entityId")`);

  // Installment plans: all or nothing.
  bad('installment plan incomplete', `select p.id, p."installmentCount", count(i.id), count(t.id), coalesce(sum(i.amount),0), p."financedAmount" from installment_plans p left join installments i on i."planId"=p.id left join transactions t on t."installmentId"=i.id where true ${W('p')} group by p.id having count(i.id)<>p."installmentCount" or count(t.id)<>p."installmentCount" or coalesce(sum(i.amount),0)<>p."financedAmount" or (select count(*) from audit_events a where a."entityId"=p.id and a.action='installment_plan.created')<>1`);
  bad('installment txn cancelled but installment not (or reverse)', `select i.id, i.status, t.status from installments i join transactions t on t."installmentId"=i.id where (i.status='CANCELLED') <> (t.status='CANCELLED') ${W('t')}`);

  // Card statements recomputed independently.
  const sts = sql(`select s."cardId", s.id, s."closingDate", s."totalAmount", s."paidAmount", s."creditBroughtForward", s."creditApplied", s.status,
     coalesce((select sum(-p.amount) from transactions t join postings p on p."transactionId"=t.id where t."cardStatementId"=s.id and t.status<>'CANCELLED' and t.kind<>'CARD_PAYMENT' and p."accountId"=c."accountId"),0),
     coalesce((select sum(p.amount) from transactions t join postings p on p."transactionId"=t.id where t."cardStatementId"=s.id and t.status<>'CANCELLED' and t.kind='CARD_PAYMENT' and p."accountId"=c."accountId"),0)
     from card_statements s join cards c on c.id=s."cardId" where true ${W('c')} order by s."cardId", s."closingDate"`, db);
  let card = null, carry = 0n;
  for (const [cardId, id, closing, total, paid, cbf, applied, status, wantTotal, wantPaid] of sts) {
    if (cardId !== card) { card = cardId; carry = 0n; }
    const T = micro(wantTotal), P = micro(wantPaid);
    const due = max0(T - P), surplus = max0(P - T), ap = carry < due ? carry : due;
    if (micro(total) !== T || micro(paid) !== P) out.push(`statement ${closing} total/paid stale: stored ${total}/${paid} ledger ${wantTotal}/${wantPaid}`);
    if (micro(cbf) !== carry || micro(applied) !== ap) out.push(`statement ${closing} carry stale: stored cbf=${cbf} applied=${applied} expected ${carry}/${ap}`);
    const outstanding = due - ap;
    if (status === 'PAID' && outstanding !== 0n) out.push(`statement ${closing} PAID with outstanding`);
    if (status !== 'PAID' && outstanding === 0n && (T > 0n || P > 0n)) out.push(`statement ${closing} ${status} but nothing outstanding`);
    carry = carry - ap + surplus;
    void id;
  }
  bad('card account movement without statement', `select t.id from transactions t join postings p on p."transactionId"=t.id join cards c on c."accountId"=p."accountId" where t."cardStatementId" is null and t.status<>'CANCELLED' ${W('t')}`);

  // Refund links.
  bad('credit over-linked', `select l."creditTransactionId", sum(l.amount), (select abs(sum(p.amount)) from postings p where p."transactionId"=l."creditTransactionId" and p."categoryId" is not null) from transaction_refund_links l where l."unlinkedAt" is null ${W('l')} group by 1 having sum(l.amount) > (select abs(sum(p.amount)) from postings p where p."transactionId"=l."creditTransactionId" and p."categoryId" is not null)`);
  bad('expense over-refunded (links + active reversals > gross)', `select e.id, g.gross, coalesce(l.s,0), coalesce(r.s,0) from transactions e
     join lateral (select sum(p.amount) gross from postings p where p."transactionId"=e.id and p."categoryId" is not null) g on true
     left join lateral (select sum(amount) s from transaction_refund_links where "expenseTransactionId"=e.id and "unlinkedAt" is null) l on true
     left join lateral (select -sum(p.amount) s from transactions x join postings p on p."transactionId"=x.id and p."categoryId" is not null where x."reversalOfId"=e.id and x.status<>'CANCELLED') r on true
     where e.kind='EXPENSE' and e."reversalOfId" is null ${W('e')} and coalesce(l.s,0)+coalesce(r.s,0) > g.gross`);
  bad('active link on cancelled movement', `select l.id from transaction_refund_links l join transactions c on c.id=l."creditTransactionId" join transactions e on e.id=l."expenseTransactionId" where l."unlinkedAt" is null and (c.status='CANCELLED' or e.status='CANCELLED') ${W('l')}`);
  bad('active reversal of cancelled purchase', `select x.id from transactions x join transactions e on e.id=x."reversalOfId" where x.status<>'CANCELLED' and e.status='CANCELLED' ${W('x')}`);
  bad('refund.linked audit not exactly once', `select l.id from transaction_refund_links l where true ${W('l')} and (select count(*) from audit_events a where a."entityId"=l.id and a.action='refund.linked')<>1`);
  bad('refund.unlinked audit mismatch', `select l.id from transaction_refund_links l where true ${W('l')} and (select count(*) from audit_events a where a."entityId"=l.id and a.action='refund.unlinked') <> (case when l."unlinkedAt" is null then 0 else 1 end)`);

  // Bill payments and decisions.
  bad('debit over-allocated', `select b."transactionId", sum(b.amount), (select sum(p.amount) from postings p where p."transactionId"=b."transactionId" and p."categoryId" is not null) from bill_payments b where true ${W('b')} group by 1 having sum(b.amount) > (select sum(p.amount) from postings p where p."transactionId"=b."transactionId" and p."categoryId" is not null)`);
  bad('bill_payment link audit count mismatch', `select b.id from bill_payments b where true ${W('b')} and (select count(*) from audit_events a where a."entityId"=b."billId" and a.action='bill.payment_linked' and a.reason like 'transaction='||b."transactionId"||'%') - (select count(*) from audit_events a where a."entityId"=b."billId" and a.action='bill.payment_unlinked' and a.reason like 'transaction='||b."transactionId"||'%') <> 1`);
  const adj = sql(`select b.id, coalesce((select sum(amount) from bill_adjustments a where a."billId"=b.id and a."revokedAt" is null),0) from bills b where exists(select 1 from bill_adjustments a where a."billId"=b.id and a."revokedAt" is null) ${W('b')}`, db);
  for (const [billId, decided] of adj) {
    // Returned money on the debits of this bill: an upper bound (all refunds/reversals of linked active debits).
    const [[returned]] = sql(`select coalesce(sum(x),0) from (select coalesce((select sum(amount) from transaction_refund_links l where l."expenseTransactionId"=bp."transactionId" and l."unlinkedAt" is null),0) + coalesce((select -sum(p.amount) from transactions r join postings p on p."transactionId"=r.id and p."categoryId" is not null where r."reversalOfId"=bp."transactionId" and r.status<>'CANCELLED'),0) x from bill_payments bp join transactions t on t.id=bp."transactionId" and t.status<>'CANCELLED' where bp."billId"='${billId}') s`, db);
    if (micro(decided) > micro(returned)) out.push(`bill ${billId}: active decisions ${decided} exceed returned money ${returned}`);
  }

  // Expected charges.
  bad('matched charge without live transaction', `select e.id from expected_charges e join recurring_rules r on r.id=e."ruleId" where e.status='MATCHED' ${W('r')} and not exists(select 1 from transactions t where t."expectedChargeId"=e.id and t.status<>'CANCELLED')`);
  bad('transaction linked to non-matched charge', `select t.id, e.status from transactions t join expected_charges e on e.id=t."expectedChargeId" where e.status<>'MATCHED' ${W('t')}`);
  bad('duplicate expected charge per rule+date', `select "ruleId","dueDate" from expected_charges group by 1,2 having count(*)>1`);
  bad('movement idempotency key duplicated', `select "idempotencyKey" from transactions where "idempotencyKey" is not null group by 1 having count(*)>1`);
  sqlMany(queued.map(([, q]) => q), db).forEach((rows, i) => { if (rows.length) out.push(`${queued[i][0]}: ${rows.length} (${rows.slice(0, 3).map((r) => r.join(',')).join(' ; ')})`); });
  return out;
}

/** Needs track_commit_timestamp=on: movements committed after the account was archived. */
export function movementsAfterArchive(db, accountId) {
  return sql(`select t.id from transactions t join postings p on p."transactionId"=t.id
    where p."accountId"='${accountId}' and t.kind<>'CARD_PAYMENT'
    and pg_xact_commit_timestamp(t.xmin) > (select max(pg_xact_commit_timestamp(a.xmin)) from audit_events a where a.action in ('account.archived','card.archived') and (a."entityId"='${accountId}' or a."entityId" in (select id from cards where "accountId"='${accountId}')))`, db);
}
