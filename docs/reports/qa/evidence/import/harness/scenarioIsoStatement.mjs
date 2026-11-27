// Cross-household check with a REAL foreign statement id and a real foreign reversal purchase. Fresh empty database.
import { setup, createApi, wrap, genericCsv, GENERIC } from '../repro/_lib.mjs';
const base = process.argv[2] ?? 'http://127.0.0.1:3343';
const A = await setup(base, 'isoA');
console.log('open', (await A.api.raw('PATCH', '/instance/registration', { open: true })).status);
const bApi = createApi(base);
await bApi.ok('POST', '/auth/register', { email: `isob-${Date.now()}@example.test`, password: 'synthetic-password-123', displayName: 'Other Synthetic' });
const B = await wrap(bApi);
const bank = await A.account('a-bank', 'EUR', '100');
const cardA = await A.card('a-card');
const cardB = await B.card('b-card');
const pb = await B.preview(cardB.accountId, genericCsv([{ date: '2026-09-10', description: 'B PURCHASE', amount: '-50.00' }]), GENERIC);
await B.confirm(pb.batchId, B.selectAll(pb.records));
const foreign = (await B.api.ok('GET', `/cards/${cardB.cardId}/statements`))[0];
const pc = await A.preview(cardA.accountId, genericCsv([{ date: '2026-10-05', description: 'PAYMENT', amount: '9.00' }]), GENERIC);
const r = await A.confirmRaw(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: bank, statementId: foreign.id, allowExcess: true }]);
console.log('foreign statement exists:', !!foreign?.id, '->', r.status, JSON.stringify(r.json?.errors?.map((e) => e.message)), 'imported', r.json?.imported);
console.log('B statement unchanged:', (await B.api.ok('GET', `/cards/${cardB.cardId}/statements`))[0].paidAmount, '| A bank', await A.balance(bank));
