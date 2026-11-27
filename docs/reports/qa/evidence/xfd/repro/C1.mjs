// C1: default bill comparison mixes two contracts of one provider. Fresh empty database.
import { boot, setup, verdicts, control } from './_lib.mjs';
const api = await setup(boot());
const mk = (providerId, contractId, month, end, total) => api.post('/bills', { providerId, contractId, periodStart: `2026-${month}-01`, periodEnd: `2026-${month}-${end}`, issueDate: `2026-${month}-${end}`, dueDate: `2026-${month}-${end}`, totalAmount: total, currency: 'EUR' });
const contract = async (providerId, name, amount) => (await api.post('/contracts', { providerId, name, contractedAmount: amount, priceType: 'FIXED', currency: 'EUR', startDate: '2025-01-01' })).id;

const solo = await api.provider('Fornecedor um contrato');
const soloC = await contract(solo, 'So internet', '30.00');
await mk(solo, soloC, '01', '25', '30.00');
const s2 = await mk(solo, soloC, '02', '25', '30.00');
const ctrl = await api.get(`/bills/${s2.id}/variance`);
control('single contract: no variation', ctrl.totalDelta === '0.000000', ctrl.totalDelta);

const prov = await api.provider('Fornecedor dois contratos');
const net = await contract(prov, 'Internet casa', '30.00');
const mob = await contract(prov, 'Movel', '80.00');
await mk(prov, net, '01', '25', '30.00');
await mk(prov, mob, '01', '28', '80.00');
const netFeb = await mk(prov, net, '02', '25', '30.00');
const v = await api.get(`/bills/${netFeb.id}/variance`);
console.log(`internet Feb 30.00 vs default previous total=${v.previous.totalAmount} (${v.previous.periodEnd}) delta=${v.totalDelta} (${v.totalDeltaPercent}%)`);
console.log('narrative:', v.narrative);
const analysis = await api.post(`/bills/${netFeb.id}/analyse`);
const inbox = await api.get('/inbox');
const alerts = inbox.filter((i) => i.subject?.id === netFeb.id && i.evidence?.detectedByRule === 'bill-variance-decomposition');
console.log(`analyse -> ${JSON.stringify(analysis)}; inbox alerts: ${JSON.stringify(alerts.map((a) => a.title))}`);
const defect = v.previous.totalAmount === '80.000000' && v.totalDelta === '-50.000000';

// Same period end for both contracts: which sibling is the "previous" one is a tie.
const tie = await api.provider('Fornecedor mesmo ciclo');
const a = await contract(tie, 'A', '10.00'); const b = await contract(tie, 'B', '90.00');
await mk(tie, b, '03', '31', '90.00'); await mk(tie, a, '03', '31', '10.00');
const aApr = await mk(tie, a, '04', '30', '10.00');
const t = await api.get(`/bills/${aApr.id}/variance`);
console.log(`same period end: A Apr 10.00 compared with ${t.previous.totalAmount} (delta ${t.totalDelta})`);
verdicts([['C1', defect, `contract Internet (30 -> 30) reported as ${v.totalDelta} against the Movel bill; alerts=${alerts.length}`]]);
