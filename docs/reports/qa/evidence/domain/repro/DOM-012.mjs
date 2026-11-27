// A meal card can be topped up by transfer from an account in ANOTHER currency (ADR-0017 allows same currency only).
import { setup, call, ok, verdict } from './_common.mjs';
const c = await setup();
const vr = (await ok('POST', '/benefit-cards', { name: 'VR BRL', currency: 'BRL', openingBalance: '0' })).id;
const r = await call('POST', '/transactions/transfer', { fromAccountId: c.bank, toAccountId: vr, amount: '5.00', currency: 'EUR', receivedAmount: '30.00', receivedCurrency: 'BRL', date: '2026-11-20', description: 'EUR para VR em BRL' });
const balances = (await ok('GET', '/accounts')).map((a) => [a.name, a.currency, a.balance]);
verdict(r.status === 201, { status: r.status, balances });
