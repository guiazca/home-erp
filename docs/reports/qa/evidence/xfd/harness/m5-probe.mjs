import { boot, setup } from '../repro/_lib.mjs';
const api = await setup(boot());
const acc = await api.account('Conta'); const cat = await api.category('Cat');
for (let i = 0; i < 6; i++) await api.expense(acc, cat, `${i + 1}.00`, '2026-05-10', `seq-${i}`);
const p1 = await api.get('/transactions?limit=2');
await api.get(`/transactions?limit=2&cursor=${p1.nextCursor}`);
console.log('ids', p1.items.map((t) => t.description));
