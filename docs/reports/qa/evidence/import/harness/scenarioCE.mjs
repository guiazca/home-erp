// Scenario C (legitimate identical movements) and E (the bank changes a line between exports).
import { toMicro, cents, uiDefaultSelections, uiTick, GENERIC } from '../repro/_lib.mjs';
import { session } from './session.mjs';
import { FORMATS } from './scenarioA.mjs';

const ctx = await session(process.argv[2] ?? 'http://127.0.0.1:3343');
await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
let n = 0;
const acc = (cur = 'EUR') => ctx.account(`CE-${Date.now()}-${++n}`, cur, '1000.00');
const csv = (rows, header = 'date;description;amount') => [header, ...rows.map((r) => (Array.isArray(r) ? r.join(';') : r))].join('\n');
const A = ['2026-10-06', 'MERCADO EXEMPLO', '-15.00'];
const count = async (a) => `${(await ctx.movements(a)).length} mov, balance ${await ctx.balance(a)}`;
const v = (p) => p.records.map((r) => r.verdict + (r.linkCandidate ? '+link' : '')).join(',');
async function load(a, rows, how, mapping = GENERIC, header) {
  const p = await ctx.preview(a, csv(rows, header), mapping);
  let sels;
  if (how === 'ui') sels = uiDefaultSelections(p);
  else if (how === 'api') sels = ctx.selectAll(p.records);
  else sels = uiTick(ctx, how.map((i) => p.records[i]));
  const r = sels.length ? await ctx.confirm(p.batchId, sels) : { imported: 0, skipped: 0, errors: [] };
  return `[${v(p)}] sent=${sels.length} imp=${r.imported} skip=${r.skipped} err=${r.errors.length} -> ${await count(a)}`;
}

console.log('== C1 two equal purchases in one file (expected 2 / 970)');
for (const how of ['ui', 'api', [0, 1]]) { const a = await acc(); console.log(`  ${JSON.stringify(how)}: ${await load(a, [A, A], how)}`); }
console.log('== C2 same, loaded again (expected stays 2 / 970)');
{ const a = await acc(); await load(a, [A, A], 'api'); console.log('  ui :', await load(a, [A, A], 'ui')); console.log('  api:', await load(a, [A, A], 'api')); console.log('  ui tick line 2 only:', await load(a, [A, A], [1])); }
console.log('== C3 split across two files (second file holds the OTHER purchase; expected 2)');
for (const how of ['ui', 'api', [0]]) { const a = await acc(); await load(a, [A], 'api'); console.log(`  ${JSON.stringify(how)}: ${await load(a, [A], how)}`); }
console.log('== C4 day N has one, day N+1 export has both (expected 2 / 970)');
for (const [label, how] of [['ui default', 'ui'], ['api all', 'api'], ['ui tick 2nd', [1]], ['ui tick 1st', [0]], ['ui tick both (both look identical)', [0, 1]]]) {
  const a = await acc(); await load(a, [A], 'api'); console.log(`  ${label}: ${await load(a, [A, A], how)}`);
}
console.log('== C5 3 copies in the file, 2 already imported (expected 3 / 955)');
for (const how of ['ui', 'api', [2], [0, 1, 2]]) { const a = await acc(); await load(a, [A, A], 'api'); console.log(`  ${JSON.stringify(how)}: ${await load(a, [A, A, A], how)}`); }
console.log('== C5b 2 copies in a later file after 3 imported (expected stays 3)');
{ const a = await acc(); await load(a, [A, A, A], 'api'); console.log('  api:', await load(a, [A, A], 'api')); }
console.log('== C6 manual movement already registered for ONE of two purchases (expected 2 / 970)');
for (const [label, how] of [['ui default', 'ui'], ['api all', 'api'], ['ui tick one', [0]], ['ui tick both', [0, 1]]]) {
  const a = await acc(); await ctx.expenseTx(a, '15.00', '2026-10-06', 'mercado (manual)'); console.log(`  ${label}: ${await load(a, [A, A], how)}`);
}
console.log('== C7 running balance column: distinct balances per line, generic file (expected 2)');
{
  const header = 'date;description;amount;balance';
  const a = await acc();
  await load(a, [[...A, '985.00']], 'api', GENERIC, header);
  const p = await ctx.preview(a, csv([[...A, '985.00'], [...A, '970.00']], header), GENERIC);
  console.log('  verdicts:', p.records.map((r) => `${r.verdict}:${r.duplicateReason}`), 'ui default sends', uiDefaultSelections(p).length);
}
console.log('== C7b same with Millennium and Bradesco layouts (running balance read and then ignored)');
for (const f of ['millennium', 'bradesco']) {
  const fmt = FORMATS[f];
  const a = await acc(fmt.currency);
  const one = { day: 6, cents: -1500, desc: 'MERCADO EXEMPLO', doc: '' };
  let p = await ctx.preview(a, fmt.render([one], 6), fmt.mapping); await ctx.confirm(p.batchId, ctx.selectAll(p.records));
  p = await ctx.preview(a, fmt.render([one, { ...one }], 7), fmt.mapping);
  console.log(`  ${f}: verdicts ${v(p)} ui default sends ${uiDefaultSelections(p).length} warnings=${p.warnings.length}`);
}
console.log('== C8 a DIFFERENT purchase with the same amount 2 days later (expected 2)');
for (const [label, how] of [['ui default', 'ui'], ['api all', 'api'], ['ui tick', [0]]]) {
  const a = await acc(); await load(a, [A], 'api'); console.log(`  ${label}: ${await load(a, [['2026-10-08', 'OUTRA LOJA EXEMPLO', '-15.00']], how)}`);
}
console.log('== C9 non-latin descriptions, two different shops same day/amount (expected 2 on first load; no collision)');
{
  const a = await acc();
  const rows = [['2026-10-06', 'Ψωμί', '-4.00'], ['2026-10-06', '東京ラーメン', '-4.00']];
  const p = await ctx.preview(a, csv(rows), GENERIC);
  console.log('  ', p.records.map((r) => `${r.description}:${r.verdict}:${r.duplicateReason}`));
}

// ---------------------------------------------------------------- E
const BASE = ['2026-10-06', 'COMPRA CAFÉ CENTRAL, LDA', '-15.00'];
const e = async (label, changed, mapping = GENERIC, header, baseRow = BASE) => {
  const a = await acc();
  await load(a, [baseRow], 'api', mapping, header);
  const p = await ctx.preview(a, csv([changed], header), mapping);
  const ui = uiDefaultSelections(p).length;
  // what happens if the person ticks it in the web, and if the API sends it plainly
  const rTick = await ctx.confirm(p.batchId, uiTick(ctx, p.records));
  const afterTick = (await ctx.movements(a)).length;
  const a2 = await acc();
  await load(a2, [baseRow], 'api', mapping, header);
  const api = await load(a2, [changed], 'api', mapping, header);
  console.log(`  ${label}: verdict=${p.records[0].verdict} uiDefaultSelected=${ui} | ui-tick imp=${rTick.imported} skip=${rTick.skipped} err=${rTick.errors.length} mov=${afterTick} | api-plain ${api.replace(/^\[[^\]]*\] /, '')}`);
};
console.log('== E same economic movement, one thing changed by the bank (start: 1 movement)');
await e('identical', BASE);
await e('accents/case/spacing', ['2026-10-06', 'compra  cafe central, lda', '-15.00']);
await e('punctuation only', ['2026-10-06', 'COMPRA CAFÉ CENTRAL LDA', '-15.00']);
await e('amount written -15 instead of -15.00', ['2026-10-06', BASE[1], '-15']);
await e('amount written -15.0', ['2026-10-06', BASE[1], '-15.0']);
await e('description changed', ['2026-10-06', 'CAFE CENTRAL LISBOA', '-15.00']);
await e('booking date +1', ['2026-10-07', BASE[1], '-15.00']);
await e('booking date +4', ['2026-10-10', BASE[1], '-15.00']);
await e('wrong sign', ['2026-10-06', BASE[1], '15.00']);
console.log('== E value date column changes only (mapping uses booking date)');
await e('value date differs', ['2026-10-06', '2026-10-09', BASE[1], '-15.00'], GENERIC, 'date;valuedate;description;amount', ['2026-10-06', '2026-10-06', BASE[1], '-15.00']);
console.log('== E bank identifier');
const EXT = { ...GENERIC, externalId: 'id' };
const H = 'date;description;amount;id';
await e('id disappears', [...BASE, ''], EXT, H, [...BASE, 'TX1']);
await e('id appears', [...BASE, 'TX1'], EXT, H, [...BASE, '']);
await e('id changes', [...BASE, 'TX2'], EXT, H, [...BASE, 'TX1']);
await e('same id, DIFFERENT movement (other date, text, amount)', ['2026-10-20', 'OUTRA COISA EXEMPLO', '-99.00', 'TX1'], EXT, H, [...BASE, 'TX1']);
console.log('== E repeated identifier inside one file: 3 different movements, expected 3 / 940');
for (const [label, how] of [['ui default', 'ui'], ['api all', 'api']]) {
  const a = await acc();
  console.log(`  ${label}: ${await load(a, [['2026-10-01', 'AA EXEMPLO', '-10.00', '000'], ['2026-10-02', 'BB EXEMPLO', '-20.00', '000'], ['2026-10-03', 'CC EXEMPLO', '-30.00', '000']], how, EXT, H)}`);
}
console.log('== E row order changed (3 movements, two equal; expected stays 3)');
{
  const a = await acc();
  const rows = [['2026-10-06', 'X EXEMPLO', '-15.00'], ['2026-10-06', 'Y EXEMPLO', '-15.00'], ['2026-10-06', 'X EXEMPLO', '-15.00']];
  await load(a, rows, 'api');
  console.log('  reversed api:', await load(a, [...rows].reverse(), 'api'));
}
console.log('== E wrong currency via currency column');
{
  const a = await acc();
  const M = { ...GENERIC, currency: 'cur' };
  await load(a, [[...A, 'EUR']], 'api', M, 'date;description;amount;cur');
  console.log('  later export says USD:', await load(a, [[...A, 'USD']], 'api', M, 'date;description;amount;cur'));
}
console.log('== E same statement imported with another mapping (reference column as description)');
{
  const a = await acc();
  const header = 'date;description;amount;memo';
  await load(a, [[...A, 'OUTRO TEXTO']], 'api', GENERIC, header);
  console.log('  ', await load(a, [[...A, 'OUTRO TEXTO']], 'api', { ...GENERIC, description: 'memo' }, header));
}
