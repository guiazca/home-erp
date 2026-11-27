// CON-002: parallel identical POST /recurring bypasses the "duplicate active rule" refusal. usage: node CON-002.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const { c, account } = await household(); const accountId = await account(); const name = uniq('Renda');
const body = { name, currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-05', expectedAmount: '500.00', accountId };
const rs = await Promise.all(Array.from({ length: 2 }, () => c.post('/recurring', body)));
const again = await c.post('/recurring', body);
const rules = must(await c.get('/recurring'), 'list').filter((r) => r.name === name);
verdict(rules.length > 1, `parallel statuses ${rs.map((r) => r.status)}; sequential repeat ${again.status}; active rules with same name/account: ${rules.length}; next charges per rule: ${rules.map((r) => r.nextCharges.length)}`);
