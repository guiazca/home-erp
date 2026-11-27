// Installment and sub-cent inputs: 500 on impossible splits; sub-cent total silently shortened; first
// statement before the purchase accepted; a sub-cent payment makes the displayed amount unpayable.
import { setup, call, ok, verdict } from './_common.mjs';
const c = await setup();
const card = await ok('POST', '/cards', { name: 'Cartao', currency: 'EUR', closingDay: 20, dueDay: 5 });
const inst = (extra) => call('POST', '/transactions/installment-purchase', { cardId: card.id, categoryId: c.exp, currency: 'EUR', purchaseDate: '2026-11-10', description: 'parcelas', ...extra });
const out = {};
out.tooSmall = (await inst({ totalAmount: '0.05', installmentCount: 12 })).status;
out.zero = (await inst({ totalAmount: '0', installmentCount: 2 })).status;
const sub = await inst({ totalAmount: '10.005', installmentCount: 3 });
out.subCent = { status: sub.status, requested: '10.005', chargedToCard: (await ok('GET', '/cards')).find((x) => x.id === card.id).currentDebt };
const early = await inst({ totalAmount: '30.00', installmentCount: 3, firstStatementMonth: '2020-01' });
out.firstStatementBeforePurchase = { status: early.status, oldestStatement: (await ok('GET', `/cards/${card.id}/statements`)).at(-1).closingDate, purchaseDate: '2026-11-10' };
const card2 = await ok('POST', '/cards', { name: 'Cartao 2', currency: 'EUR', closingDay: 20, dueDay: 5 });
await ok('POST', '/transactions/expense', { cardId: card2.id, categoryId: c.exp, amount: '99.00', currency: 'EUR', date: '2026-11-10', description: 'x' });
await ok('POST', '/transactions/card-payment', { cardId: card2.id, fromAccountId: c.bank, amount: '0.000001', date: '2026-11-11' });
const left = (await ok('GET', `/cards/${card2.id}/statements`))[0].outstanding;
out.subCentPayment = { outstanding: left, shownInUiAs: Number(left).toFixed(2), payingTheShownValue: (await call('POST', '/transactions/card-payment', { cardId: card2.id, fromAccountId: c.bank, amount: Number(left).toFixed(2), date: '2026-11-11' })).status };
verdict(out.tooSmall === 500 || out.zero === 500 || early.status === 201, out);
