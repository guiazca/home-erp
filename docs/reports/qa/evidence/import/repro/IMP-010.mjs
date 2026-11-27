// IMP-010: the API proposes linking to a manual movement, the web has no control for it: the only web actions are leave or duplicate.
// API part runs against <apiBase>; the web part reads the shipped source (second argument: repository root).
import { readFileSync } from 'node:fs';
import { setup, uiDefaultSelections, uiTick, genericCsv, GENERIC, report } from './_lib.mjs';
const repo = process.argv[3] ?? '<repo>';
const ctx = await setup(process.argv[2], 'imp010');
await ctx.rule('EXEMPLO', ctx.expense);
const acc = await ctx.account('manual', 'EUR', '1000.00');
await ctx.expenseTx(acc, '40.00', '2026-10-06', 'loja (manual)');
const file = genericCsv([{ date: '2026-10-06', description: 'LOJA EXEMPLO', amount: '-40.00' }]);
const p = await ctx.preview(acc, file, GENERIC);
const preselected = uiDefaultSelections(p).length;
await ctx.confirm(p.batchId, uiTick(ctx, p.records));
const uiMentions = ['ImportPage.tsx', 'CardLineChoice.tsx', 'BenefitImport.tsx'].filter((f) => readFileSync(`${repo}/apps/web/src/pages/${f}`, 'utf8').includes('linkCandidate'));
const detail = { verdict: p.records[0].verdict, apiLinkCandidate: p.records[0].linkCandidate, preselected, webFilesReadingLinkCandidate: uiMentions,
  afterTickingInWeb: { movements: (await ctx.movements(acc)).length, balance: await ctx.balance(acc), expected: '1 movement, 960.000000' } };
report('IMP-010', Boolean(p.records[0].linkCandidate) && uiMentions.length === 0, detail);
