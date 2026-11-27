// Control for the "recategorize vs cancel" scenario: is recategorising an already cancelled movement refused sequentially?
import { household, must } from './lib.mjs';
const hh = await household(); const A = await hh.account(); const e = await hh.expense(A);
must(await hh.c.del(`/transactions/${e}`, { reason: 'sintetico' }), 'cancel');
const r = await hh.c.patch(`/transactions/${e}/category`, { categoryId: hh.expenseCats[1] });
console.log('sequential recategorize after cancel ->', r.status, r.text.slice(0, 160));
