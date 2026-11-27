// C2: a one-off bill line is reported as a tariff (price) effect. Fresh empty database.
import { boot, setup, verdicts, control, micro, fmt } from './_lib.mjs';
const api = await setup(boot());
const energy = { description: 'Energia', lineType: 'ENERGY', quantity: '100', unit: 'kWh', unitPrice: '0.2', amount: '20.00' };
async function scenario(name, extra) {
  const p = await api.provider(name);
  const total = fmt(extra.reduce((s, l) => s + micro(l.amount), micro('20.00')));
  const mk = (m, lines, totalAmount) => api.post('/bills', { providerId: p, periodStart: `2026-${m}-01`, periodEnd: `2026-${m}-28`, issueDate: `2026-${m}-28`, dueDate: `2026-${m}-28`, totalAmount, currency: 'EUR', consumption: '100', consumptionUnit: 'kWh', lines });
  await mk('01', [energy], '20.00');
  const cur = await mk('02', [energy, ...extra], total);
  const v = await api.get(`/bills/${cur.id}/variance`);
  console.log(`${name}: delta=${v.totalDelta} consumption=${v.consumptionEffect} price=${v.priceEffect} tax=${v.taxEffect} unexplained=${v.unexplained}`);
  return { v, id: cur.id };
}
const none = await scenario('Controlo sem linha extra', []);
control('same tariff, same consumption -> no price effect', none.v.priceEffect === '0.000000', none.v.priceEffect);
const other = await scenario('Linha pontual OTHER', [{ description: 'Taxa de reativacao (unica)', lineType: 'OTHER', amount: '15.00' }]);
console.log('narrative:', other.v.narrative);
const untyped = await scenario('Linha pontual sem tipo', [{ description: 'Deslocacao tecnica', amount: '15.00' }]);
const oneOff = await scenario('Linha pontual ONE_OFF', [{ description: 'Equipamento', lineType: 'ONE_OFF', amount: '15.00' }]);
await scenario('Linha pontual FIXED_FEE', [{ description: 'Ativacao', lineType: 'FIXED_FEE', amount: '15.00' }]);
await api.post(`/bills/${other.id}/analyse`);
const alert = (await api.get('/inbox')).find((i) => i.subject?.id === other.id);
console.log('alert:', alert?.title, '|', alert?.description);
const defect = [other, untyped, oneOff].every((s) => s.v.priceEffect === '15.000000');
verdicts([['C2', defect, `unit price unchanged (0.20) but priceEffect=${other.v.priceEffect}`]]);
