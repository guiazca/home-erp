// One spec per OpenAPI operation. `key` must match "METHOD /api/v1/..." of docs-json.
// flags: pub (public), admin (instance administrator only), self (allowed to read-only),
// alt: extra variants of the same operation carrying further nested id fields.
import { ref, iso, monthStart } from './fixtures.mjs';
import { uniq, email, PASSWORD } from './lib.mjs';

const R = [];
const add = (key, build, flags = {}) => R.push({ key, build, ...flags });
const get = (key, path, query, flags) => add(key, () => ({ method: 'GET', path, ...(query ? { query } : {}) }), flags);
const call = (key, method, path, body, flags) => add(key, () => ({ method, path: typeof path === 'function' ? path() : path, body: typeof body === 'function' ? body() : body }), flags);

// ---- accounts
get('GET /accounts', ['/accounts']);
call('POST /accounts', 'POST', ['/accounts'], () => ({ name: uniq('a'), kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: ref('person'), institutionId: ref('institution') }));
get('GET /accounts/totals', ['/accounts/totals']);
get('GET /accounts/{id}', ['/accounts/', ref('account')]);
call('PATCH /accounts/{id}', 'PATCH', ['/accounts/', ref('account')], () => ({ name: uniq('ren'), holderPersonId: ref('person'), institutionId: ref('institution') }));
call('POST /accounts/{id}/archive', 'POST', ['/accounts/', ref('account'), '/archive'], {});
add('POST /accounts/{id}/reactivate', () => ({ method: 'POST', path: ['/accounts/', ref('account'), '/reactivate'], body: {} }), { pre: (c, req) => c.post(req.path.join('').replace('reactivate', 'archive'), {}) });

// ---- auth
call('POST /auth/invites/preview', 'POST', ['/auth/invites/preview'], { token: ref('inviteRow', 'token') }, { pub: true });
add('POST /auth/login', () => ({ method: 'POST', path: ['/auth/login'], body: { email: ref('member', 'email'), password: PASSWORD } }), { pub: true });
call('POST /auth/logout', 'POST', ['/auth/logout'], {}, { self: true, special: true });
get('GET /auth/me', ['/auth/me']);
get('GET /auth/members', ['/auth/members']);
call('POST /auth/password', 'POST', ['/auth/password'], { currentPassword: PASSWORD, newPassword: PASSWORD + '-novo' }, { self: true, special: true });
call('POST /auth/password-reset', 'POST', ['/auth/password-reset'], { token: 'x'.repeat(43), newPassword: PASSWORD }, { pub: true, special: true });
call('POST /auth/register', 'POST', ['/auth/register'], () => ({ email: email('m'), password: PASSWORD, displayName: 'matrix', inviteToken: ref('inviteRow', 'token') }), { pub: true });

// ---- backup (instance admin, proxied to the fake agent)
const NAME = 'home-erp-20261101T000000Z';
const adm = { admin: true };
get('GET /backup/backups', ['/backup/backups'], { destination: 'default' }, adm);
call('POST /backup/backups', 'POST', ['/backup/backups'], {}, adm);
call('POST /backup/backups/{name}/rehearse', 'POST', [`/backup/backups/${NAME}/rehearse`], {}, adm);
call('POST /backup/backups/{name}/restore', 'POST', [`/backup/backups/${NAME}/restore`], { confirm: `RESTAURAR ${NAME}`, password: PASSWORD }, adm);
call('POST /backup/backups/{name}/verify', 'POST', [`/backup/backups/${NAME}/verify`], {}, adm);
call('PUT /backup/config', 'PUT', ['/backup/config'], { retention: { keepLast: 3 } }, adm);
get('GET /backup/jobs', ['/backup/jobs'], null, adm);
get('GET /backup/jobs/{id}', ['/backup/jobs/00000000-0000-0000-0000-000000000001'], null, adm);
get('GET /backup/status', ['/backup/status'], null, adm);

// ---- benefit cards
get('GET /benefit-cards', ['/benefit-cards'], { holderPersonId: ref('person') });
call('POST /benefit-cards', 'POST', ['/benefit-cards'], () => ({ name: uniq('bc'), currency: 'EUR', holderPersonId: ref('person') }));
get('GET /benefit-cards/report', ['/benefit-cards/report'], { holderPersonId: ref('person') });
call('PATCH /benefit-cards/{id}', 'PATCH', ['/benefit-cards/', ref('benefitCard')], () => ({ name: uniq('bc'), holderPersonId: ref('person') }));
call('POST /benefit-cards/{id}/archive', 'POST', ['/benefit-cards/', ref('benefitCard'), '/archive'], {});
add('POST /benefit-cards/{id}/reactivate', () => ({ method: 'POST', path: ['/benefit-cards/', ref('benefitCard'), '/reactivate'], body: {} }), { pre: (c, req) => c.post(req.path.join('').replace('reactivate', 'archive'), {}) });
get('GET /benefit-cards/{id}/movements', ['/benefit-cards/', ref('benefitCard'), '/movements']);
call('POST /benefit-cards/{id}/purchases', 'POST', ['/benefit-cards/', ref('benefitCard'), '/purchases'], { amount: '350.00', date: iso(-1), description: 'mixed', categoryId: ref('expenseCategory'), otherPayment: { accountId: ref('account'), amount: '100.00' } });
call('POST /benefit-cards/{id}/purchases/{purchaseId}/reversals', 'POST', ['/benefit-cards/', ref('benefitPurchase'), '/purchases/', ref('benefitPurchase', 'purchaseId'), '/reversals'], { amount: '5.00', date: iso(-1) });
call('POST /benefit-cards/{id}/top-ups', 'POST', ['/benefit-cards/', ref('benefitCard'), '/top-ups'], { amount: '5.00', date: iso(-1) });

// ---- bills
call('POST /bills', 'POST', ['/bills'], () => ({ providerId: ref('contract', 'providerId'), contractId: ref('contract'), periodStart: iso(-60), periodEnd: iso(-31), issueDate: iso(-30), dueDate: iso(5), totalAmount: '80.00', currency: 'EUR', billNumber: uniq('N') }));
get('GET /bills/history/{providerId}', ['/bills/history/', ref('bill', 'providerId')]);
call('POST /bills/{id}/adjustments', 'POST', ['/bills/', ref('returnedBill'), '/adjustments'], { kind: 'REDUCTION', amount: '10.00' });
call('POST /bills/{id}/adjustments/{adjustmentId}/revoke', 'POST', ['/bills/', ref('adjustment', 'billId'), '/adjustments/', ref('adjustment', 'adjustmentId'), '/revoke'], { reason: 'matrix' });
call('POST /bills/{id}/analyse', 'POST', ['/bills/', ref('bill'), '/analyse'], {});
get('GET /bills/{id}/audit', ['/bills/', ref('bill'), '/audit']);
call('POST /bills/{id}/audit', 'POST', ['/bills/', ref('bill'), '/audit'], {});
call('POST /bills/{id}/payments', 'POST', ['/bills/', ref('bill'), '/payments'], { transactionId: ref('expense') });
call('DELETE /bills/{id}/payments/{transactionId}', 'DELETE', ['/bills/', ref('paidBill'), '/payments/', ref('paidBill', 'transactionId')], undefined);
get('GET /bills/{id}/settlement', ['/bills/', ref('bill'), '/settlement']);
get('GET /bills/{id}/variance', ['/bills/', ref('bill'), '/variance'], { previousBillId: ref('bill', 'id', 'prev') });

// ---- budgets
get('GET /budgets', ['/budgets']);
call('PUT /budgets/limits', 'PUT', ['/budgets/limits'], { month: monthStart(), categoryId: ref('freshCategory'), currency: 'EUR', plannedAmount: '12.00' });
add('DELETE /budgets/limits', () => ({ method: 'DELETE', path: ['/budgets/limits'], query: { month: monthStart(), categoryId: ref('budgetLine', 'categoryId'), currency: 'EUR' } }));
get('GET /budgets/status', ['/budgets/status'], { month: monthStart() });

// ---- calendar
get('GET /calendar', ['/calendar'], { from: iso(-30), to: iso(30), personId: ref('person') });
call('POST /calendar/events', 'POST', ['/calendar/events'], () => ({ title: uniq('ev'), startDate: iso(3), personId: ref('person') }));
get('GET /calendar/events/{id}', ['/calendar/events/', ref('calendarEvent')]);
call('PATCH /calendar/events/{id}', 'PATCH', ['/calendar/events/', ref('calendarEvent')], () => ({ title: uniq('ev2'), personId: ref('person') }));
call('PUT /calendar/events/{id}/occurrences/{date}', 'PUT', ['/calendar/events/', ref('calendarEvent'), `/occurrences/${iso(10)}`], { status: 'PAID' });

// ---- cards
get('GET /cards', ['/cards']);
call('POST /cards', 'POST', ['/cards'], () => ({ name: uniq('c'), currency: 'EUR', closingDay: 10, dueDay: 20, paymentAccountId: ref('account'), holderPersonId: ref('person'), institutionId: ref('institution') }));
get('GET /cards/statements/{statementId}', ['/cards/statements/', ref('cardWithPurchase', 'statementId')]);
call('PATCH /cards/{id}', 'PATCH', ['/cards/', ref('card')], () => ({ name: uniq('c2'), paymentAccountId: ref('account'), holderPersonId: ref('person') }));
call('POST /cards/{id}/archive', 'POST', ['/cards/', ref('card'), '/archive'], {});
add('POST /cards/{id}/reactivate', () => ({ method: 'POST', path: ['/cards/', ref('card'), '/reactivate'], body: {} }), { pre: (c, req) => c.post(req.path.join('').replace('reactivate', 'archive'), {}) });
get('GET /cards/{id}/statements', ['/cards/', ref('cardWithPurchase'), '/statements']);
get('GET /cards/{id}/unassigned-movements', ['/cards/', ref('unassigned'), '/unassigned-movements']);
call('POST /cards/{id}/unassigned-movements/{transactionId}/assign', 'POST', ['/cards/', ref('unassigned'), '/unassigned-movements/', ref('unassigned', 'transactionId'), '/assign'], {});

// ---- categories + rules
get('GET /categories', ['/categories']);
get('GET /categories/flat', ['/categories/flat']);
call('POST /categories', 'POST', ['/categories'], () => ({ name: uniq('cat'), type: 'EXPENSE', parentId: ref('freshCategory') }));
call('PATCH /categories/{id}', 'PATCH', ['/categories/', ref('freshCategory')], () => ({ name: uniq('cat') }));
get('GET /categorization/rules', ['/categorization/rules']);
call('POST /categorization/rules', 'POST', ['/categorization/rules'], () => ({ pattern: uniq('pattern'), categoryId: ref('expenseCategory') }));
call('PATCH /categorization/rules/{id}', 'PATCH', ['/categorization/rules/', ref('rule')], { categoryId: ref('expenseCategory'), priority: 5 });
call('DELETE /categorization/rules/{id}', 'DELETE', ['/categorization/rules/', ref('rule')], undefined);

// ---- contracts
get('GET /contracts', ['/contracts']);
call('POST /contracts', 'POST', ['/contracts'], () => ({ providerId: ref('provider'), name: uniq('ctr'), currency: 'EUR', startDate: iso(-10), categoryId: ref('expenseCategory'), holderPersonId: ref('person'), responsiblePersonId: ref('person', 'id', 'resp') }));
call('PATCH /contracts/{id}', 'PATCH', ['/contracts/', ref('contract')], () => ({ name: uniq('ctr2'), categoryId: ref('expenseCategory'), holderPersonId: ref('person'), responsiblePersonId: ref('person', 'id', 'resp') }));
add('PATCH /contracts/{id}#provider', () => ({ method: 'PATCH', path: ['/contracts/', ref('contract')], body: { providerId: ref('provider') } }), { variant: 'PATCH /contracts/{id}' });
get('GET /contracts/{id}/bills', ['/contracts/', ref('bill', 'contractId'), '/bills']);
get('GET /contracts/{id}/debits/{transactionId}/audit', ['/contracts/', ref('contractDebit'), '/debits/', ref('contractDebit', 'transactionId'), '/audit']);
call('POST /contracts/{id}/debits/{transactionId}/audit', 'POST', ['/contracts/', ref('contractDebit'), '/debits/', ref('contractDebit', 'transactionId'), '/audit'], {});
get('GET /contracts/{id}/history', ['/contracts/', ref('contract'), '/history']);

// ---- dashboard, fx
get('GET /dashboard/summary', ['/dashboard/summary']);
get('GET /exchange-rates', ['/exchange-rates']);
call('POST /exchange-rates', 'POST', ['/exchange-rates'], () => ({ fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.17', referenceDate: iso(-1), source: uniq('src') }));

// ---- imports
get('GET /imports', ['/imports']);
call('POST /imports', 'POST', ['/imports'], () => ({ accountId: ref('account'), filename: 'm.csv', content: `date,description,amount\n${iso(-3)},${uniq('row')},-1.00\n`, mapping: { date: 'date', description: 'description', amount: 'amount' } }));
call('POST /imports/{id}/confirm', 'POST', ['/imports/', ref('importBatch'), '/confirm'], { selections: [{ recordId: ref('importBatch', 'recordId'), categoryId: ref('expenseCategory') }] });
add('POST /imports/{id}/confirm#link', () => ({ method: 'POST', path: ['/imports/', ref('importBatch'), '/confirm'], body: { selections: [{ recordId: ref('importBatch', 'recordId'), linkToTransactionId: ref('expense') }] } }), { variant: 'POST /imports/{id}/confirm', allowSkip: true });
get('GET /imports/{id}/preview', ['/imports/', ref('importBatch'), '/preview']);

// ---- inbox
get('GET /inbox', ['/inbox']);
get('GET /inbox/counts', ['/inbox/counts']);
call('POST /inbox/run-checks', 'POST', ['/inbox/run-checks'], {});
call('PATCH /inbox/{id}/resolve', 'PATCH', ['/inbox/', ref('reviewItem'), '/resolve'], { action: 'RESOLVED' });
call('PATCH /inbox/{id}/snooze', 'PATCH', ['/inbox/', ref('reviewItem'), '/snooze'], { until: iso(9) });

// ---- instance
get('GET /instance', ['/instance']);
get('GET /instance/public', ['/instance/public'], null, { pub: true });
call('PATCH /instance/registration', 'PATCH', ['/instance/registration'], { open: true }, adm);

// ---- investments
get('GET /investments/institutions', ['/investments/institutions']);
get('GET /investments/assets', ['/investments/assets']);
call('POST /investments/assets', 'POST', ['/investments/assets'], () => ({ assetClass: 'ETF', code: 'E' + Math.random().toString(36).slice(2, 10).toUpperCase(), name: uniq('etf') }));
get('GET /investments/assets/{id}', ['/investments/assets/', ref('asset')]);
call('PATCH /investments/assets/{id}', 'PATCH', ['/investments/assets/', ref('asset')], () => ({ name: uniq('as2') }));
call('POST /investments/assets/{id}/archive', 'POST', ['/investments/assets/', ref('asset'), '/archive'], {});
add('POST /investments/assets/{id}/reactivate', () => ({ method: 'POST', path: ['/investments/assets/', ref('asset'), '/reactivate'], body: {} }), { pre: (c, req) => c.post(req.path.join('').replace('reactivate', 'archive'), {}) });
get('GET /investments/portfolios', ['/investments/portfolios']);
call('POST /investments/portfolios', 'POST', ['/investments/portfolios'], () => ({ name: uniq('pf'), institutionId: ref('institution'), holderPersonId: ref('person') }));
get('GET /investments/portfolios/{id}', ['/investments/portfolios/', ref('portfolio')]);
call('PATCH /investments/portfolios/{id}', 'PATCH', ['/investments/portfolios/', ref('portfolio')], () => ({ name: uniq('pf2'), institutionId: ref('institution'), holderPersonId: ref('person') }));
call('POST /investments/portfolios/{id}/archive', 'POST', ['/investments/portfolios/', ref('portfolio'), '/archive'], {});
add('POST /investments/portfolios/{id}/reactivate', () => ({ method: 'POST', path: ['/investments/portfolios/', ref('portfolio'), '/reactivate'], body: {} }), { pre: (c, req) => c.post(req.path.join('').replace('reactivate', 'archive'), {}) });

// ---- invites, members
get('GET /invites', ['/invites'], null, adm);
call('POST /invites', 'POST', ['/invites'], () => ({ personId: ref('person') }), adm);
call('POST /invites/{id}/revoke', 'POST', ['/invites/', ref('inviteRow'), '/revoke'], {}, adm);
get('GET /maintenance', ['/maintenance'], null, { pub: true });
get('GET /members', ['/members'], null, adm);
call('PATCH /members/{id}', 'PATCH', ['/members/', ref('member')], { role: 'VIEWER' }, adm);
call('POST /members/{id}/password-reset', 'POST', ['/members/', ref('member'), '/password-reset'], {}, adm);
call('POST /members/{id}/restore', 'POST', ['/members/', ref('revokedMember'), '/restore'], {}, adm);
call('POST /members/{id}/revoke', 'POST', ['/members/', ref('member'), '/revoke'], { reason: 'matrix' }, adm);

// ---- people, profile, providers
get('GET /people', ['/people']);
call('POST /people', 'POST', ['/people'], () => ({ displayName: uniq('p') }));
call('PATCH /people/{id}', 'PATCH', ['/people/', ref('person')], () => ({ displayName: uniq('p2') }));
get('GET /profile', ['/profile']);
call('PATCH /profile', 'PATCH', ['/profile'], { preferences: { language: 'pt-PT' } }, { self: true });
get('GET /providers', ['/providers']);
call('POST /providers', 'POST', ['/providers'], () => ({ name: uniq('prov') }));
call('PATCH /providers/{id}', 'PATCH', ['/providers/', ref('provider')], () => ({ name: uniq('prov2') }));

// ---- recurring
get('GET /recurring', ['/recurring']);
call('POST /recurring', 'POST', ['/recurring'], () => ({ name: uniq('r'), currency: 'EUR', frequency: 'MONTHLY', startDate: iso(1), categoryId: ref('expenseCategory'), accountId: ref('account'), contractId: ref('contract'), responsiblePersonId: ref('person') }));
call('POST /recurring/charges/{chargeId}/dismiss', 'POST', ['/recurring/charges/', ref('charge'), '/dismiss'], { reason: 'matrix dismiss' });
call('POST /recurring/charges/{chargeId}/match', 'POST', ['/recurring/charges/', ref('charge'), '/match'], { transactionId: ref('charge', 'transactionId') });
call('PATCH /recurring/{id}', 'PATCH', ['/recurring/', ref('recurring')], () => ({ name: uniq('r2'), categoryId: ref('expenseCategory'), accountId: ref('account'), contractId: ref('contract'), responsiblePersonId: ref('person') }));
call('POST /recurring/{id}/generate', 'POST', ['/recurring/', ref('recurring'), '/generate'], {});

// ---- refunds
get('GET /refunds/candidates', ['/refunds/candidates'], { creditId: ref('refundable', 'creditId') });
call('POST /refunds/links', 'POST', ['/refunds/links'], { creditTransactionId: ref('refundable', 'creditId'), allocations: [{ expenseTransactionId: ref('refundable', 'expenseId'), amount: '10.00' }] });
call('POST /refunds/links/{id}/unlink', 'POST', ['/refunds/links/', ref('refundLink'), '/unlink'], { reason: 'matrix' });

// ---- reports
get('GET /reports/annual', ['/reports/annual']);
get('GET /reports/balances', ['/reports/balances'], { holderPersonId: ref('person') });
get('GET /reports/monthly', ['/reports/monthly'], { holderPersonId: ref('person') });
get('GET /reports/export/annual', ['/reports/export/annual']);
get('GET /reports/export/transactions', ['/reports/export/transactions'], { accountId: ref('expense', 'accountId'), categoryId: ref('expenseCategory'), holderPersonId: ref('person'), from: iso(-90), to: iso(1) });
get('GET /reports/export/transactions.json', ['/reports/export/transactions.json'], { accountId: ref('expense', 'accountId'), from: iso(-90), to: iso(1) });

// ---- system, health
get('GET /system/version', ['/system/version'], null, { pub: true, special: true });
get('GET /health/live', ['/health/live'], null, { pub: true, root: true });
get('GET /health/ready', ['/health/ready'], null, { pub: true, root: true });

// ---- transactions
get('GET /transactions', ['/transactions'], { accountId: ref('expense', 'accountId') });
add('GET /transactions#filters', () => ({ method: 'GET', path: ['/transactions'], query: { categoryId: ref('expenseCategory'), holderPersonId: ref('person'), responsiblePersonId: ref('person', 'id', 'r'), cursor: ref('expense') } }), { variant: 'GET /transactions', allowSkip: true });
call('POST /transactions/card-payment', 'POST', ['/transactions/card-payment'], { cardId: ref('cardWithPurchase'), fromAccountId: ref('account'), amount: '20.00', date: iso(-1), statementId: ref('cardWithPurchase', 'statementId') });
call('POST /transactions/card-refund', 'POST', ['/transactions/card-refund'], () => ({ cardId: ref('cardWithPurchase'), categoryId: ref('incomeCategory'), amount: '5.00', date: iso(-1), description: 'refund', purchaseTransactionId: ref('cardWithPurchase', 'purchaseId'), idempotencyKey: uniq('refund-key') }));
call('POST /transactions/expense', 'POST', ['/transactions/expense'], { accountId: ref('account'), categoryId: ref('expenseCategory'), amount: '3.00', currency: 'EUR', date: iso(-1), description: 'x' });
add('POST /transactions/expense#card', () => ({ method: 'POST', path: ['/transactions/expense'], body: { cardId: ref('card'), categoryId: ref('expenseCategory'), amount: '3.00', currency: 'EUR', date: iso(-1), description: 'x' } }), { variant: 'POST /transactions/expense' });
call('POST /transactions/income', 'POST', ['/transactions/income'], { accountId: ref('account'), categoryId: ref('incomeCategory'), amount: '3.00', currency: 'EUR', date: iso(-1), description: 'x' });
call('POST /transactions/installment-purchase', 'POST', ['/transactions/installment-purchase'], { cardId: ref('card'), categoryId: ref('expenseCategory'), totalAmount: '30.00', installmentCount: 3, currency: 'EUR', purchaseDate: iso(-1), description: 'x' });
call('POST /transactions/transfer', 'POST', ['/transactions/transfer'], { fromAccountId: ref('account', 'id', 'from'), toAccountId: ref('account', 'id', 'to'), amount: '3.00', currency: 'EUR', date: iso(-1), description: 'x', feeAmount: '0.50', feeCategoryId: ref('expenseCategory') });
call('DELETE /transactions/{id}', 'DELETE', ['/transactions/', ref('expense')], { reason: 'matrix cancel' });
call('PATCH /transactions/{id}/category', 'PATCH', ['/transactions/', ref('expense'), '/category'], { categoryId: ref('freshCategory') });
get('GET /transactions/{id}/refunds', ['/transactions/', ref('refundLink', 'creditId'), '/refunds']);
call('PATCH /transactions/{id}/responsible', 'PATCH', ['/transactions/', ref('expense'), '/responsible'], { personId: ref('person') });
get('GET /transactions/{id}/rule-proposal', ['/transactions/', ref('expense'), '/rule-proposal']);

// ---- transfers
get('GET /transfers/candidates', ['/transfers/candidates']);
call('POST /transfers/pair', 'POST', ['/transfers/pair'], { debitTransactionId: ref('pair', 'debitId'), creditTransactionId: ref('pair', 'creditId') });
add('POST /transfers/pair#card', () => ({ method: 'POST', path: ['/transfers/pair'], body: { debitTransactionId: ref('pair', 'debitId'), creditTransactionId: ref('pair', 'creditId'), statementId: ref('cardWithPurchase', 'statementId') } }), { variant: 'POST /transfers/pair', allowSkip: true });

export const ROUTES = R;
