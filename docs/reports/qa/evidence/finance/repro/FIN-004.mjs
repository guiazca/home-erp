// FIN-004: utility bill history (and bills of a contract) are cut at 36 rows.
// GET /bills/history/:provider orders ASCENDING and takes 36: after 36 bills the NEWEST disappear.
// usage: node FIN-004.mjs <apiBase>
import { household, check, finish } from './_lib.mjs';
const { api } = await household();
const provider = (await api.ok('POST', '/providers', { name: 'Eletro Ficticia' })).id;
const months = Array.from({ length: 40 }, (_, i) => { const y = 2023 + Math.floor(i / 12), m = String((i % 12) + 1).padStart(2, '0'); return `${y}-${m}`; });
for (const ym of months) await api.ok('POST', '/bills', { providerId: provider, periodStart: `${ym}-01`, periodEnd: `${ym}-28`, issueDate: `${ym}-28`, dueDate: `${ym}-28`, totalAmount: '10', currency: 'EUR', consumption: '5', consumptionUnit: 'kWh' });
const h = await api.ok('GET', `/bills/history/${provider}`);
check('bills registered = bills in history', 40, h.length);
check('newest bill is in the history', months.at(-1), h.at(-1).periodStart.slice(0, 7));
finish();
