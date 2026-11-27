// IMP-010 through the real screen.
import { ui } from './uilib.mjs';
import { csv, balance, ledger, log, sql } from './lib.mjs';
const u = await ui();
const w = await u.fresh('i010');
await u.api('POST', '/categorization/rules', { pattern: 'REST', categoryId: w.exp });
await u.api('POST', '/transactions/expense', { accountId: w.bank, categoryId: w.exp, amount: '45.00', currency: 'EUR', date: '2026-10-02', description: 'Jantar registado a mao QA' });
await u.openImport(); await u.setSelect('#imp-account', 'Banco Ficticio');
await u.upload(csv(['03-10-2026;REST FICTICIO 123;-45,00'], 'Data;Descrição;Valor'));
await u.singleAmount(); await u.setSelect('#map-amount', 'Valor'); await u.analyse();
log('rows', await u.rows(), await u.footer());
log('every control on the row', await u.b.evaluate(`[...document.querySelector('tbody tr').querySelectorAll('input,select,button,a')].map(e => e.tagName + ':' + (e.getAttribute('aria-label')||e.textContent.trim()) + (e.tagName==='SELECT' ? ' [' + [...e.options].map(o=>o.text).slice(0,4).join(', ') + ', ...]' : ''))`));
log('page mentions "ligar"?', await u.b.evaluate(`/ligar/i.test(document.querySelector('main')?.innerText ?? document.body.innerText)`));
await u.b.shot('imp010-preview.png');
await u.tick(2);
log('ticked', await u.rows()); await u.b.shot('imp010-ticked.png');
log('result', await u.confirm()); await u.b.shot('imp010-result.png');
log('DB', balance(w.bank), ledger(w.bank));
await u.b.close();
