// A one-off non-energy line with an unchanged unit price is reported as a price/tariff increase.
import { setup, ok, verdict } from './_common.mjs';
await setup();
const providerId = (await ok('POST', '/providers', { name: 'Eletricidade' })).id;
const energy = { description: '100 kWh x 0.20', lineType: 'ENERGY', quantity: '100', unit: 'kWh', unitPrice: '0.20', amount: '20.00' };
const bill = (m, total, lines) => ok('POST', '/bills', { providerId, periodStart: `${m}-01`, periodEnd: `${m}-28`, issueDate: `${m}-28`, dueDate: `${m}-28`, totalAmount: total, currency: 'EUR', consumption: '100', consumptionUnit: 'kWh', lines });
await bill('2026-09', '20.00', [energy]);
const cur = await bill('2026-10', '50.00', [energy, { description: 'Taxa de religacao (unica)', lineType: 'OTHER', amount: '30.00' }]);
const v = await ok('GET', `/bills/${cur.id}/variance`);
await ok('POST', `/bills/${cur.id}/analyse`);
const alerts = (await ok('GET', '/inbox')).filter((i) => i.subject?.id === cur.id).map((i) => i.description);
verdict(v.priceEffect !== '0.000000', { priceEffect: v.priceEffect, unexplained: v.unexplained, limitations: v.limitations, narrative: v.narrative, alerts });
