// S4: seeded randomised reconciliation of preview against ledger, per account kind and currency.
// usage: node s4-random.mjs [seed]
import { writeFileSync } from 'node:fs';
import { session, categories, bank, creditCard, mealCard, upload, confirm, fates, postingsOf, batchRow, db, must, rng, micro, fmtMicro, sum, physicalLines } from './lib.mjs';

const SEED = Number(process.argv[3] ?? process.env.SEED ?? 20261126);
const c = await session();
const cats = await categories(c);
const R = rng(SEED);
const int = (a, b) => a + Math.floor(R() * (b - a + 1));
const pick = (l) => l[int(0, l.length - 1)];
const WORDS = ['Padaria', 'Farmácia', 'Mercado', 'Posto', 'Livraria', 'Açougue', 'Café', 'Óptica', 'Pão', 'Ginásio'];

function money(cents, decimal, thousands) {
  const abs = Math.abs(cents);
  let units = String(Math.floor(abs / 100));
  if (thousands) units = units.replace(/\B(?=(\d{3})+(?!\d))/g, decimal === ',' ? '.' : ',');
  return `${cents < 0 ? '-' : ''}${units}${decimal}${String(abs % 100).padStart(2, '0')}`;
}
const quote = (v, sep) => (v.includes(sep) || v.includes('"') || v.includes('\n') ? `"${v.replaceAll('"', '""')}"` : v);

/** mode "clean": one record per physical line. mode "shifting": adds blank lines and quoted multi-line text. */
function generate(fileNo, mode) {
  const sep = pick([';', ',', '\t']);
  const decimal = pick([',', '.']);
  const eol = pick(['\n', '\r\n']);
  const bom = R() < 0.5;
  const finalNewline = R() < 0.5;
  const phys = [['date', 'description', 'amount'].join(sep)];
  const intent = [];
  const n = int(18, 40);
  for (let i = 0; i < n; i++) {
    if (mode === 'shifting' && R() < 0.15) phys.push('');
    const roll = R();
    const day = `2026-10-${String(int(1, 28)).padStart(2, '0')}`;
    let desc = `${pick(WORDS)} F${fileNo}L${i}`;
    if (R() < 0.2) desc += `${sep}sala ${int(1, 9)}`;
    if (R() < 0.1) desc += ' "ref"';
    if (mode === 'shifting' && R() < 0.1) desc += '\nsegunda linha';
    const cents = (R() < 0.2 ? 1 : -1) * (R() < 0.1 ? int(100000, 9999999) : int(1, 99999));
    let rec;
    if (roll < 0.06) rec = { date: '2026-02-30', desc, cents, bad: 'date' };
    else if (roll < 0.10) rec = { date: day, desc, cents: null, bad: 'amount' };
    else if (roll < 0.18 && intent.some((x) => !x.bad)) {
      const src = pick(intent.filter((x) => !x.bad));
      rec = { date: src.date, desc: src.desc, cents: src.cents, copy: true };
    } else rec = { date: day, desc, cents };
    const text = [rec.date, quote(rec.desc, sep), rec.cents === null ? '' : quote(money(rec.cents, decimal, R() < 0.5), sep)].join(sep);
    rec.physicalStart = phys.join('\n').split('\n').length + 1;
    phys.push(...text.split('\n'));
    intent.push(rec);
  }
  intent.push({ trailer: true, physicalStart: phys.join('\n').split('\n').length + 1, bad: 'date', desc: 'TOTAL', cents: null });
  phys.push(['', 'TOTAL', ''].join(sep));
  const content = `${bom ? '﻿' : ''}${phys.join(eol)}${finalNewline ? eol : ''}`;
  return { sep, decimal, eol: JSON.stringify(eol), bom, finalNewline, content, intent };
}

async function target(kind, currency) {
  if (kind === 'bank') return bank(c, currency);
  if (kind === 'card') return (await creditCard(c, currency)).accountId;
  return mealCard(c, currency);
}

async function runFile(fileNo, kind, currency, mode, order) {
  const f = generate(fileNo, mode);
  const acc = await target(kind, currency);
  const mapping = { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: f.decimal };
  const b = must(await upload(c, acc, f.content, mapping, `rnd-${SEED}-${fileNo}.csv`), 'upload');
  const issues = [];
  const recs = b.records;
  if (recs.length !== f.intent.length) issues.push(`records ${recs.length} != intended ${f.intent.length}`);
  let wrongLine = 0;
  f.intent.forEach((want, i) => {
    const got = recs[i];
    if (!got) return;
    if (got.lineNumber !== want.physicalStart) wrongLine += 1;
    if (!want.bad) {
      if (got.date !== want.date) issues.push(`date rec ${i}`);
      if (got.amount === null || micro(got.amount) !== BigInt(want.cents) * 10000n) issues.push(`amount rec ${i}: ${got.amount} vs ${want.cents}c`);
      if ((got.description ?? '').replace(/\r\n/g, '\n') !== want.desc) issues.push(`description rec ${i}`);
      if (got.currency !== currency) issues.push(`currency rec ${i}`);
    } else if (!want.bad || got.errors.length === 0) issues.push(`bad rec ${i} reported without error`);
  });
  const choose = recs.map((r, i) => ({ r, want: f.intent[i] })).filter((x) => x.want && !x.want.bad && (x.want.copy || R() < 0.85));
  let chosen = choose;
  if (order === 'reverse') chosen = [...choose].reverse();
  const selections = chosen.map(({ r, want }) => {
    if (want.cents < 0) return { recordId: r.id, categoryId: cats.expense };
    if (kind === 'card') return { recordId: r.id, cardLine: 'REFUND', categoryId: cats.income };
    if (kind === 'meal') return { recordId: r.id, benefitKind: 'TOP_UP' };
    return { recordId: r.id, categoryId: cats.income };
  });
  const res = must(await confirm(c, b.batchId, selections), 'confirm');
  const rows = fates(b.batchId);
  const postings = db(`select r.id record, p.amount::text amount, p.currency, p."accountId" account, t.date::text date, t.description, t.kind::text kind, t.provenance::text provenance,
      (select q."categoryId" from postings q where q."transactionId"=t.id and q."categoryId" is not null limit 1) category
    from imported_records r join transactions t on t."importedRecordId"=r.id join postings p on p."transactionId"=t.id and p."accountId" is not null where r."batchId"='${b.batchId}'`);
  const byRecord = new Map(postings.map((p) => [p.record, p]));
  let fieldMismatch = 0;
  let persisted = 0;
  const missing = [];
  for (const { r, want } of choose) {
    const p = byRecord.get(r.id);
    if (!p) { missing.push({ line: r.lineNumber, copy: Boolean(want.copy), verdict: r.verdict }); continue; }
    persisted += 1;
    const expectedKind = want.cents < 0 ? 'EXPENSE' : kind === 'meal' ? 'BENEFIT_LOAD' : 'INCOME';
    const okCategory = kind === 'meal' && want.cents > 0 ? true : p.category === (want.cents < 0 ? cats.expense : cats.income);
    if (p.date !== r.date || micro(p.amount) !== micro(r.amount) || p.currency !== r.currency || p.description !== r.description || p.account !== acc || p.kind !== expectedKind || !okCategory || p.provenance !== 'NORMALIZED') fieldMismatch += 1;
  }
  const wantedSum = sum(choose.map((x) => BigInt(x.want.cents) * 10000n));
  const dbSum = sum(postings.map((p) => micro(p.amount)));
  const importedCount = rows.filter((r) => r.imported).length;
  const row = batchRow(b.batchId);
  const rejected = res.errors.length;
  const notSelected = f.intent.filter((x) => !x.bad).length - choose.length;
  const withError = f.intent.filter((x) => x.bad).length;
  return {
    fileNo, seed: SEED, kind, currency, mode, order, sep: JSON.stringify(f.sep), decimal: f.decimal, eol: f.eol, bom: f.bom, finalNewline: f.finalNewline,
    physical: physicalLines(f.content).length, header: 1, previewRecords: recs.length,
    unaccountedPhysical: physicalLines(f.content).length - 1 - recs.length,
    wrongLineNumbers: wrongLine,
    selected: choose.length, imported: persisted, skippedWithoutReason: res.skipped - rejected, rejectedWithError: rejected, notSelected, errorLines: withError,
    previewEquation: recs.length - (persisted + (res.skipped - rejected) + rejected + notSelected + withError),
    apiImported: res.imported, batchImportedCounter: row.imported, dbImportedFlags: importedCount, batchTotal: row.total,
    summary: b.summary,
    summaryParts: b.summary.exactDuplicates + b.summary.probableDuplicates + b.summary.withErrors + b.summary.importable,
    selectedSum: fmtMicro(wantedSum), ledgerSum: fmtMicro(dbSum), difference: fmtMicro(wantedSum - dbSum),
    fieldMismatch, missing, issues: issues.slice(0, 8),
  };
}

const matrix = [['bank', 'EUR'], ['bank', 'BRL'], ['card', 'EUR'], ['card', 'BRL'], ['meal', 'EUR'], ['meal', 'BRL']];
const all = [];
let fileNo = 0;
for (const [mode, order, repeat] of [['clean', 'file', 4], ['clean', 'reverse', 2], ['shifting', 'file', 2]]) {
  for (let k = 0; k < repeat; k++) for (const [kind, currency] of matrix) all.push(await runFile(++fileNo, kind, currency, mode, order));
}
const agg = {};
for (const r of all) {
  const key = `${r.mode}/${r.order}/${r.currency}`;
  agg[key] ??= { files: 0, physical: 0, previewRecords: 0, unaccountedPhysical: 0, wrongLineNumbers: 0, selected: 0, imported: 0, skippedWithoutReason: 0, rejectedWithError: 0, notSelected: 0, errorLines: 0, previewEquation: 0, fieldMismatch: 0, parseIssues: 0, counterMismatch: 0, summaryNotEqualTotal: 0, diffMicro: 0n };
  const a = agg[key];
  a.files += 1;
  for (const k of ['physical', 'previewRecords', 'unaccountedPhysical', 'wrongLineNumbers', 'selected', 'imported', 'skippedWithoutReason', 'rejectedWithError', 'notSelected', 'errorLines', 'previewEquation', 'fieldMismatch']) a[k] += r[k];
  a.parseIssues += r.issues.length;
  if (r.batchImportedCounter !== r.imported || r.apiImported !== r.imported || r.dbImportedFlags !== r.imported || r.batchTotal !== r.previewRecords) a.counterMismatch += 1;
  if (r.summaryParts !== r.summary.total) a.summaryNotEqualTotal += 1;
  a.diffMicro += micro(r.difference);
}
for (const [k, v] of Object.entries(agg)) console.log(k, JSON.stringify({ ...v, diffMicro: undefined, ledgerDifference: fmtMicro(v.diffMicro) }));
console.log('files', all.length, 'with parse issues', all.filter((r) => r.issues.length).map((r) => [r.fileNo, r.issues]).slice(0, 5));
writeFileSync(new URL(`../evidence/s4-random-seed${SEED}.json`, import.meta.url), JSON.stringify(all, (k, v) => (typeof v === 'bigint' ? String(v) : v), 1));
