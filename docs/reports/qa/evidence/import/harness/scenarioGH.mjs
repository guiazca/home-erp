// Scenario G (manual movements, cancellation, partial/abandoned imports) and H (two statements reconciled).
import { toMicro, cents, uiDefaultSelections, uiTick, GENERIC, genericCsv } from '../repro/_lib.mjs';
import { session } from './session.mjs';

const ctx = await session(process.argv[2] ?? 'http://127.0.0.1:3343');
const { api } = ctx;
await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
await ctx.rule('EXEMPLO ENTRADA', ctx.income, 50).catch(() => {});
let n = 0;
const uniq = () => `${Date.now()}-${++n}`;
const acc = (cur = 'EUR', opening = '1000.00') => ctx.account(`GH-${uniq()}`, cur, opening);
const row = (date, description, amount) => ({ date, description, amount });
const st = async (a) => `${(await ctx.movements(a)).length} mov/${await ctx.balance(a)}`;
const v = (p) => p.records.map((r) => r.verdict).join(',');
const prev = (a, rows) => ctx.preview(a, genericCsv(rows), GENERIC);
const brief = (r) => (r.status !== undefined ? `${r.status} ${JSON.stringify(r.json?.errors ? r.json : r.json?.detail ?? r.json)}` : JSON.stringify(r));
const apiAll = async (a, rows) => { const p = await prev(a, rows); const r = await ctx.confirm(p.batchId, ctx.selectAll(p.records)); return `[${v(p)}] imp=${r.imported} skip=${r.skipped} err=${r.errors.map((e) => e.message).join('|')}`; };
const L = row('2026-10-06', 'LOJA EXEMPLO', '-40.00');

console.log('== G1 manual first, then import');
{
  const a = await acc();
  const m = await ctx.expenseTx(a, '40.00', '2026-10-06', 'loja (manual)');
  const p = await prev(a, [L]);
  console.log('  verdict', v(p), 'linkCandidate', !!p.records[0].linkCandidate, 'ui default sends', uiDefaultSelections(p).length);
  const r = await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: p.records[0].linkCandidate.transactionId }]);
  console.log('  link (API only)', JSON.stringify(r), await st(a));
  console.log('  reimport:', await apiAll(a, [L]), await st(a));
  const b = await acc();
  await ctx.expenseTx(b, '40.00', '2026-10-06', 'loja (manual)');
  const p2 = await prev(b, [L]);
  console.log('  what the web can do: tick ->', JSON.stringify(await ctx.confirm(p2.batchId, uiTick(ctx, p2.records))), await st(b), '(one purchase; 920 means duplicated)');
}
console.log('== G1b two equal lines + one manual: both linkCandidates');
{
  const a = await acc();
  await ctx.expenseTx(a, '40.00', '2026-10-06', 'loja (manual)');
  const p = await prev(a, [L, L]);
  console.log('  ', p.records.map((r) => `${r.verdict} cand=${r.linkCandidate?.transactionId.slice(-6)} ambiguous=${r.linkCandidate?.ambiguous}`));
  const r = await ctx.confirm(p.batchId, p.records.map((x) => ({ recordId: x.id, linkToTransactionId: p.records[0].linkCandidate.transactionId })));
  console.log('  link both to the same candidate ->', JSON.stringify(r), await st(a));
  const p3 = await prev(a, [L, L]);
  console.log('  next export verdicts', v(p3), p3.records.map((x) => x.duplicateReason));
}
console.log('== G1c linkCandidate points at a movement that already holds a line of this account');
{
  const a = await acc();
  await apiAll(a, [L]);
  const p = await prev(a, [row('2026-10-07', 'OUTRA EXEMPLO', '-40.00')]);
  const r = await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: p.records[0].linkCandidate.transactionId }]);
  console.log('  verdict', v(p), 'link suggested ->', JSON.stringify(r), await st(a));
}
console.log('== G1d link without date limit (movement one year apart)');
{
  const a = await acc();
  const old = await ctx.expenseTx(a, '40.00', '2025-01-01', 'antigo');
  const p = await prev(a, [L]);
  console.log('  ', JSON.stringify(await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: old.id }])), await st(a));
}
console.log('== G2 import first, then the same purchase typed manually');
{
  const a = await acc(); await apiAll(a, [L]);
  const r = await api.raw('POST', '/transactions/expense', { accountId: a, categoryId: ctx.expense, amount: '40.00', currency: 'EUR', date: '2026-10-06', description: 'loja (manual depois)' });
  console.log('  manual after import ->', r.status, await st(a));
}
console.log('== G3 cancel then reimport; old unconfirmed batch');
{
  const a = await acc();
  const old = await prev(a, [L]);
  await apiAll(a, [L]);
  console.log('  confirm stale preview after another batch imported it:', JSON.stringify(await ctx.confirm(old.batchId, ctx.selectAll(old.records))), await st(a));
  const [t] = await ctx.movements(a);
  await ctx.cancel(t.id);
  console.log('  reimport after cancel:', await apiAll(a, [L]), await st(a));
}
console.log('== G4 category change then reimport');
{
  const a = await acc(); await apiAll(a, [L]);
  const [t] = await ctx.movements(a);
  await api.ok('PATCH', `/transactions/${t.id}/category`, { categoryId: ctx.expense2 });
  console.log('  ', await apiAll(a, [L]), await st(a));
}
console.log('== G5 purchase refunded (imported credit linked) then reimport');
{
  const a = await acc();
  const rows = [L, row('2026-10-09', 'DEVOLUCAO EXEMPLO ENTRADA', '40.00')];
  await apiAll(a, rows);
  const ts = await ctx.movements(a);
  const credit = ts.find((t) => t.kind === 'INCOME'); const exp = ts.find((t) => t.kind === 'EXPENSE');
  const r = await api.raw('POST', '/refunds/links', { creditTransactionId: credit.id, allocations: [{ expenseTransactionId: exp.id, amount: '40.00' }] });
  console.log('  link', r.status, '| reimport:', await apiAll(a, rows), await st(a));
}
console.log('== G6 abandoned preview, ignored rows, partial confirmation');
{
  const a = await acc();
  const rows = [row('2026-10-01', 'P1 EXEMPLO', '-1.00'), row('2026-10-02', 'P2 EXEMPLO', '-2.00'), row('2026-10-03', 'P3 EXEMPLO', '-3.00'), row('2026-10-04', 'P4 EXEMPLO', '-4.00')];
  await prev(a, rows);
  console.log('  after abandoned preview:', v(await prev(a, rows)));
  const p = await prev(a, rows);
  await ctx.confirm(p.batchId, ctx.selectAll(p.records).slice(0, 2));
  const again = await ctx.confirmRaw(p.batchId, ctx.selectAll(p.records).slice(2));
  console.log('  second confirm of the same batch:', brief(again));
  console.log('  re-upload:', await apiAll(a, rows), await st(a), '(expected 4 mov/990)');
  const e = await prev(a, rows);
  console.log('  empty confirm:', JSON.stringify(await ctx.confirm(e.batchId, [])), '-> history', JSON.stringify((await api.ok('GET', '/imports')).find((b) => b.id === e.batchId)));
}
console.log('== G7 same record twice inside one request, and a refused line next to good ones');
{
  const a = await acc();
  const p = await prev(a, [L, row('2026-10-07', 'BOA EXEMPLO', '-5.00')]);
  const sels = ctx.selectAll(p.records);
  const r = await ctx.confirm(p.batchId, [sels[0], sels[0], { recordId: sels[1].recordId, categoryId: ctx.income }]);
  console.log('  ', JSON.stringify(r), await st(a));
  console.log('   retry on same batch:', JSON.stringify(await ctx.confirm(p.batchId, [sels[1]])), await st(a));
}

console.log('== H1 same currency: pair then reimport both statements');
const pairIt = async (d, c, extra = {}) => api.raw('POST', '/transfers/pair', { debitTransactionId: d, creditTransactionId: c, ...extra });
const cand = async () => (await api.ok('GET', '/transfers/candidates?from=2026-10-01&to=2026-10-31')).candidates;
const one = async (a) => (await ctx.movements(a))[0];
{
  const s = await acc(); const d = await acc();
  const rs = [row('2026-10-10', 'TRF ENVIADA EXEMPLO', '-101.37')]; const rd = [row('2026-10-11', 'TRF RECEBIDA EXEMPLO ENTRADA', '101.37')];
  await apiAll(s, rs); await apiAll(d, rd);
  const ts = await one(s); const td = await one(d);
  const mine = (await cand()).filter((c) => c.debit.accountId === s);
  console.log('  candidates', mine.length, 'ambiguous', mine[0]?.ambiguous);
  console.log('  pair', (await pairIt(ts.id, td.id)).status, await st(s), await st(d));
  console.log('  reimport S:', await apiAll(s, rs), await st(s), '| D:', await apiAll(d, rd), await st(d));
  const p = await prev(s, rs);
  console.log('  web default after pairing: verdict', v(p), 'sends', uiDefaultSelections(p).length);
  const [tr] = await ctx.movements(s);
  await ctx.cancel(tr.id);
  console.log('  cancel the transfer ->', await st(s), await st(d));
  console.log('  reimport S:', await apiAll(s, rs), await st(s), '| D:', await apiAll(d, rd), await st(d));
}
console.log('== H2 BRL/EUR with rate, then reimport');
{
  await api.raw('POST', '/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.00', referenceDate: '2026-10-01', source: 'synthetic QA' });
  const s = await acc('EUR'); const d = await acc('BRL');
  const rs = [row('2026-10-12', 'WIRE OUT EXEMPLO', '-200.00')]; const rd = [row('2026-10-14', 'WIRE IN EXEMPLO ENTRADA', '1183.45')];
  await apiAll(s, rs); await apiAll(d, rd);
  const mine = (await cand()).filter((c) => c.debit.accountId === s);
  console.log('  candidates', mine.length, 'impliedRate', mine[0]?.impliedRate);
  console.log('  pair', (await pairIt((await one(s)).id, (await one(d)).id)).status, await st(s), await st(d), '(expected 800.000000 and 2183.450000)');
  console.log('  reimport S:', await apiAll(s, rs), await st(s), '| D:', await apiAll(d, rd), await st(d));
}
console.log('== H3 fee difference in the same currency');
{
  const s = await acc(); const d = await acc();
  await apiAll(s, [row('2026-10-15', 'TRF COM TAXA EXEMPLO', '-101.50')]); await apiAll(d, [row('2026-10-15', 'TRF EXEMPLO ENTRADA', '100.00')]);
  const mine = (await cand()).filter((c) => c.debit.accountId === s);
  const r = await pairIt((await one(s)).id, (await one(d)).id);
  console.log('  candidates', mine.length, 'pair', r.status, r.json?.detail);
}
console.log('== H4 ambiguous: one debit, two credits');
{
  const s = await acc(); const d1 = await acc(); const d2 = await acc();
  await apiAll(s, [row('2026-10-16', 'TRF AMB EXEMPLO', '-77.77')]);
  await apiAll(d1, [row('2026-10-16', 'IN1 EXEMPLO ENTRADA', '77.77')]); await apiAll(d2, [row('2026-10-17', 'IN2 EXEMPLO ENTRADA', '77.77')]);
  const mine = (await cand()).filter((c) => c.debit.accountId === s);
  console.log('  candidates', mine.length, 'flags', mine.map((c) => c.ambiguous), 'nothing paired automatically:', await st(s), await st(d1), await st(d2));
}
console.log('== H5 concurrency: same debit with two credits in parallel (x10), and same pair twice');
{
  let bad = 0; const statuses = {};
  for (let i = 0; i < 10; i++) {
    const s = await acc(); const d1 = await acc(); const d2 = await acc();
    const amt = (300 + i).toFixed(2);
    await apiAll(s, [row('2026-10-18', `TRF RACE${i} EXEMPLO`, `-${amt}`)]);
    await apiAll(d1, [row('2026-10-18', 'IN1 EXEMPLO ENTRADA', amt)]); await apiAll(d2, [row('2026-10-18', 'IN2 EXEMPLO ENTRADA', amt)]);
    const [ts, t1, t2] = [await one(s), await one(d1), await one(d2)];
    const rr = await Promise.all([pairIt(ts.id, t1.id), pairIt(ts.id, i % 2 ? t2.id : t1.id)]);
    rr.forEach((r) => (statuses[r.status] = (statuses[r.status] ?? 0) + 1));
    if ((await ctx.movements(s)).length !== 1 || toMicro(await ctx.balance(s)) !== 1000000000n - toMicro(amt)) bad++;
  }
  console.log('  broken runs', bad, 'of 10; statuses', JSON.stringify(statuses));
}
console.log('== H6 manual one side + imported other side');
{
  const s = await acc(); const d = await acc();
  const m = await ctx.expenseTx(s, '55.00', '2026-10-19', 'manual trf out');
  await apiAll(d, [row('2026-10-19', 'IN EXEMPLO ENTRADA', '55.00')]);
  console.log('  pair', (await pairIt(m.id, (await one(d)).id)).status);
  const p = await prev(s, [row('2026-10-19', 'BANK TRF OUT EXEMPLO', '-55.00')]);
  console.log('  later bank statement of the manual side: verdict', v(p), 'candidate', !!p.records[0].linkCandidate, 'link ->', JSON.stringify(await ctx.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: p.records[0].linkCandidate.transactionId }])), await st(s));
  console.log('  reimport:', await apiAll(s, [row('2026-10-19', 'BANK TRF OUT EXEMPLO', '-55.00')]), await st(s), '| D', await apiAll(d, [row('2026-10-19', 'IN EXEMPLO ENTRADA', '55.00')]), await st(d));
}
