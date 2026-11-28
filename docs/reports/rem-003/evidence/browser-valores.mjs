// REM-003 browser pass by the implementer: real Chrome (headless, no background network),
// trusted mouse clicks and inserted text, real API on PostgreSQL. Synthetic data only.
// Driver: copy of docs/reports/qa/evidence/coord/harness/browser-offline.mjs that also exposes `send`.
// Needs a throwaway API (:3347), web (:5187) and, for the residue check, BROWSER_DB in the
// disposable container home-erp-test-rem003-pg.
import { openBrowser } from './drv.mjs';
import { execFileSync } from 'node:child_process';
import { createClient, PASSWORD } from '../../qa/evidence/finance/harness/lib/base.mjs';
const API = 'http://127.0.0.1:3347', WEB = 'http://127.0.0.1:5187';
const api = createClient(API);
const email = 'browser-' + Date.now() + '@exemplo.local';
await api.ok('POST', '/auth/register', { email, password: PASSWORD, displayName: 'Browser Ficticio' });
const flat = await api.ok('GET', '/categories/flat');
const E = flat.find((c) => c.type === 'EXPENSE' && c.parentId).id, I = flat.find((c) => c.type === 'INCOME').id;
const bank = (await api.ok('POST', '/accounts', { name: 'Banco Ficticio', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000', openingBalanceDate: '2026-01-01' })).id;
await api.ok('POST', '/accounts', { name: 'Real Ficticio', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '0' });
const idle = (await api.ok('POST', '/accounts', { name: 'Parada Ficticia', kind: 'ASSET', type: 'SAVINGS', currency: 'EUR', openingBalance: '1000', openingBalanceDate: '2026-01-01' })).id;
const card = (await api.ok('POST', '/cards', { name: 'Cartao Ficticio', currency: 'EUR', closingDay: 20, dueDay: 28, creditLimit: '3000' })).id;
const meal = (await api.ok('POST', '/benefit-cards', { name: 'Refeicao Ficticia', currency: 'EUR', openingBalance: '50.00', openingBalanceDate: '2026-01-01' })).id;
const prov = (await api.ok('POST', '/providers', { name: 'Luz Ficticia', serviceType: 'electricity' })).id;

const b = await openBrowser({ artifacts: './shots' });
const results = []; const check = (name, ok, detail = '') => { results.push(ok); console.log((ok ? 'ok    ' : 'FAIL  ') + name + (detail ? '  ' + detail : '')); };
const HELPERS = `const nameOf = (el) => (el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || el.textContent || '').trim();`;
const js = (code) => b.evaluate('(async () => { ' + HELPERS + code + ' })()');
const fieldExpr = (label) => `[...document.querySelectorAll('input,select,textarea')].find((el) => nameOf(el).startsWith(${JSON.stringify(label)}))`;
const buttonExpr = (text, root = 'document') => `[...${root}.querySelectorAll('button,a')].find((el) => nameOf(el).startsWith(${JSON.stringify(text)}) && el.offsetParent !== null)`;
const present = async (expr, label) => { for (let i = 0; i < 60; i++) { if (await js('return Boolean(' + expr + ')')) return; await b.sleep(100); } throw new Error('não encontrado: ' + label + '\n' + (await b.text()).slice(0, 900)); };
const mouse = async (expr, label) => {
  await present(expr, label);
  const p = await js('const el = ' + expr + "; el.scrollIntoView({ block: 'center' }); await new Promise((r) => requestAnimationFrame(() => r())); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };");
  for (const type of ['mousePressed', 'mouseReleased']) await b.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await b.sleep(300);
};
const click = (text, root) => mouse(buttonExpr(text, root), 'botão ' + text);
const type = async (label, text) => {
  await mouse(fieldExpr(label), 'campo ' + label);
  await js('const el = ' + fieldExpr(label) + '; el.focus(); el.select(); return 1');
  if (text === '') { await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', windowsVirtualKeyCode: 8 }); await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', windowsVirtualKeyCode: 8 }); }
  else await b.send('Input.insertText', { text });
  await b.sleep(150);
};
const setDirect = async (label, value) => { await present(fieldExpr(label), label); await js('const el = ' + fieldExpr(label) + "; const proto = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement; Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, " + JSON.stringify(value) + "); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return 1"); await b.sleep(150); };
const choose = async (label, optionText) => { await present(`[...((${fieldExpr(label)})?.options ?? [])].find((o) => o.text.includes(${JSON.stringify(optionText)}))`, 'opção ' + optionText); const v = await js('return [...(' + fieldExpr(label) + ').options].find((o) => o.text.includes(' + JSON.stringify(optionText) + ')).value'); await setDirect(label, v); };
const state = (label) => js('const el = ' + fieldExpr(label) + "; const ids = (el.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean); return { value: el.value, valid: el.validity.valid, message: el.validationMessage, note: ids.map((i) => document.getElementById(i)?.textContent ?? '').join(' ') }");
const writes = () => js('return (window.__writes ?? []).slice()');
const spy = () => js("if (!window.__spy) { window.__spy = true; window.__writes = []; const f = window.fetch; window.fetch = (u, i) => { if (i && i.method && i.method !== 'GET') window.__writes.push({ method: i.method, url: String(u), body: i.body ? JSON.parse(i.body) : null }); return f(u, i); }; } window.__writes = []; return 1");
const open = async (path) => { await b.goto(WEB + path); await b.sleep(600); await spy(); };

/** The matrix every monetary field has to pass. */
const probe = async (screen, label, currency = 'EUR') => {
  await present(fieldExpr(label), screen + ' / ' + label);
  await type(label, '1.234'); const a = await state(label);
  await type(label, '1,234'); const c = await state(label);
  await type(label, '1.234,56'); const d = await state(label);
  await type(label, '12.50'); const e = await state(label);
  const ok = a.valid && a.note.includes('Lido como 1234') && !c.valid && c.value === '1,234' && c.note.includes('casas decimais') && d.valid && d.note.includes('Lido como 1234.56'.replace('.', ',')) && e.valid && !e.note.includes('Lido');
  check(screen + ' · ' + label, ok, ok ? '' : JSON.stringify({ a, c, d, e }));
};

try {
  await b.goto(WEB + '/'); await type('Email', email); await type('Palavra-passe', PASSWORD); await click('Entrar'); await b.has('Contas');

  console.log('--- field matrix');
  await open('/contas'); await click('Nova conta'); await probe('Contas (nova)', 'Saldo inicial');
  await open('/transacoes'); await click('Despesa'); await probe('Despesa', 'Valor');
  await open('/transacoes'); await click('Receita'); await probe('Receita', 'Valor');
  await open('/transacoes'); await click('Transferência'); await choose('De', 'Banco Ficticio'); await choose('Para', 'Real Ficticio'); await probe('Transferência', 'Valor enviado'); await probe('Transferência (outra moeda)', 'Valor recebido', 'BRL');
  await open('/transacoes'); await click('Parcelado'); await probe('Parcelada', 'Valor total');
  await open('/servicos'); await click('Registar fatura'); await probe('Fatura', 'Total');
  await open('/recorrencias'); await click('Nova recorrência'); await probe('Recorrência', 'Valor esperado');
  await open('/orcamento'); await click('Novo limite'); await probe('Orçamento (novo)', 'Limite');
  await open('/cartoes'); await click('Novo cartão'); await probe('Cartão (novo)', 'Limite');
  await open('/cartoes'); await click('Editar'); await probe('Cartão (editar)', 'Limite');
  await open('/beneficios'); await click('Novo cartão'); await probe('Cartão alimentação (novo)', 'Saldo inicial'); await probe('Cartão alimentação (novo)', 'Carregamento mensal previsto');
  await open('/beneficios'); await click('Refeicao Ficticia'); await click('Registar carregamento'); await probe('Carregamento', 'Valor (EUR)');
  await open('/beneficios'); await click('Refeicao Ficticia'); await click('Registar compra'); await probe('Compra com cartão alimentação', 'Total da compra');
  await open('/contratos'); await click('Novo contrato'); await probe('Contrato', 'Valor por período'); await probe('Contrato', 'Desconto por período'); await probe('Contrato', 'Diferença tolerada');
  await open('/calendario'); await click('Novo evento'); await probe('Calendário', 'Valor (opcional)');


  await open('/cartoes'); await click('Registar devolução'); await probe('Devolução ao cartão', 'Valor devolvido');
  await open('/beneficios'); await click('Refeicao Ficticia'); await click('Editar'); await probe('Cartão alimentação (editar)', 'Carregamento mensal previsto');
  await open('/beneficios'); await click('Refeicao Ficticia'); await click('Registar compra'); await mouse(fieldExpr('Pagamento misto'), 'misto'); await probe('Compra mista', 'Valor pago por esse meio');
  const bought = await api.ok('POST', '/benefit-cards/' + meal + '/purchases', { amount: '10.00', date: '2026-11-10', description: 'Almoco Ficticio', categoryId: E });
  await open('/beneficios'); await click('Refeicao Ficticia'); await click('Estornar'); await probe('Estorno', 'Valor (EUR)');
  await api.ok('PUT', '/budgets/limits', { month: new Date().toISOString().slice(0, 7) + '-15', categoryId: E, currency: 'EUR', plannedAmount: '100' });
  await open('/orcamento'); await click('Editar limite'); await probe('Orçamento (editar)', 'Novo limite');
  // A contract with a paid bill of which part came back: settlement, share and refund link.
  const contract = (await api.ok('POST', '/contracts', { providerId: prov, name: 'Contrato Ficticio', priceType: 'VARIABLE', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-01-01' })).id;
  const paidBill = (await api.ok('POST', '/bills', { providerId: prov, contractId: contract, periodStart: '2026-08-01', periodEnd: '2026-08-31', issueDate: '2026-09-01', dueDate: '2026-09-20', totalAmount: '2000.00', currency: 'EUR' })).id;
  const debit = (await api.ok('POST', '/transactions/expense', { accountId: bank, categoryId: E, amount: '2000.00', currency: 'EUR', date: '2026-09-18', description: 'Debito Luz' })).id;
  await api.ok('POST', '/bills/' + paidBill + '/payments', { transactionId: debit });
  const back = (await api.ok('POST', '/transactions/income', { accountId: bank, categoryId: I, amount: '1500.00', currency: 'EUR', date: '2026-09-25', description: 'Devolvido Luz' })).id;
  await open('/transacoes'); await type('Pesquisar', 'Devolvido Luz'); await b.sleep(1200); await click('Reembolso'); await click('Identificar como reembolso'); await b.sleep(900);
  await probe('Reembolso', 'Valor a associar a Debito Luz');
  await click('Preencher o elegível de Debito Luz'); const el = await state('Valor a associar a Debito Luz');
  check('«Preencher elegível» escreve um valor válido', el.valid && el.value === '2000,00', el.value);
  await api.ok('POST', '/refunds/links', { creditTransactionId: back, allocations: [{ expenseTransactionId: debit, amount: '1500.00' }] });
  await open('/servicos'); await b.sleep(900); await click('Regularização pendente'); await b.sleep(900);
  await probe('Regularização', 'Valor a regularizar');
  await type('Valor a regularizar', '1.234'); await click('O fornecedor reduziu a fatura'); await b.sleep(300);
  const dialog = await js("return document.querySelector('dialog[open]').textContent");
  check('o diálogo da regularização diz o valor que vai enviar', /1234,00/.test(dialog.replace(/\s/g, ' ')), dialog.slice(0, 120));
  await b.shot('settlement-dialog.png'); await click('Confirmar', 'document.querySelector("dialog[open]")'); await b.sleep(900);
  const settled = await api.ok('GET', '/bills/' + paidBill + '/settlement');
  check('regularização: guardado 1234', settled.adjustments[0]?.amount === '1234.000000', JSON.stringify(settled.adjustments.map((a) => a.amount)));
  const secondBill = (await api.ok('POST', '/bills', { providerId: prov, contractId: contract, periodStart: '2026-09-01', periodEnd: '2026-09-30', issueDate: '2026-10-01', dueDate: '2026-10-20', totalAmount: '3000.00', currency: 'EUR' })).id;
  await open('/contratos'); await click('Conferir cobranças'); await b.sleep(600); await setDirect('Com fatura', secondBill); await b.sleep(900);
  await probe('Ligar débito', 'Valor para esta fatura');
  await type('Valor para esta fatura', '1,234');
  check('«Ligar débito» fica bloqueado com valor ilegível', await js('return ' + buttonExpr('Ligar débito') + '.disabled'));
  // The debit split itself (UI-002): what is stored when «1.234» is typed.
  const second = (await api.ok('POST', '/transactions/expense', { accountId: bank, categoryId: E, amount: '2000.00', currency: 'EUR', date: '2026-10-18', description: 'Debito Dois' })).id;
  await open('/contratos'); await click('Conferir cobranças'); await b.sleep(600); await setDirect('Com fatura', secondBill); await b.sleep(900);
  await setDirect('Ligar um débito a esta fatura', second); await type('Valor para esta fatura', '1.234'); await click('Ligar débito'); await b.sleep(900);
  const share = (await writes()).find((x) => x.url.endsWith('/payments'));
  check('repartição de débito: «1.234» enviado como 1234', share?.body.amount === '1234', JSON.stringify(share?.body));

  console.log('--- UI-002: what really gets stored');
  await open('/servicos'); await click('Registar fatura');
  await setDirect('Início do período', '2026-10-01'); await setDirect('Fim do período', '2026-10-31'); await type('Total', '1.234'); await type('Consumo (opcional)', '2.500'); await b.shot('bill-form.png');
  await click('Registar fatura', 'document.querySelector("main form")'); await b.sleep(900);
  const bill = (await api.ok('GET', '/bills/history/' + prov)).find((x) => String(x.periodStart).startsWith('2026-10'));
  check('fatura: «1.234» guardado como 1234 e consumo «2.500» como 2500', bill?.totalAmount === '1234.000000' && /^2500(\.0+)?$/.test(bill?.consumption ?? ''), JSON.stringify({ total: bill?.totalAmount, consumption: bill?.consumption }));
  await open('/recorrencias'); await click('Nova recorrência'); await type('Nome', 'Renda Ficticia'); await type('Valor esperado', '1.234'); await click('Criar recorrência'); await b.sleep(900);
  const rule = (await api.ok('GET', '/recurring')).find((r) => r.name === 'Renda Ficticia');
  check('recorrência: «1.234» guardado como 1234', rule?.expectedAmount === '1234.000000', String(rule?.expectedAmount));
  await open('/transacoes'); await click('Despesa'); await type('Valor', '1,234'); await type('Descrição', 'Recusada'); await choose('Categoria', ''); await setDirect('Categoria', E); await choose('Pago com', 'Banco Ficticio');
  await click('Guardar'); await b.sleep(700);
  check('envio bloqueado com casas a mais: nenhum pedido de escrita (clique)', (await writes()).length === 0, JSON.stringify(await writes()));
  await mouse(fieldExpr('Descrição'), 'Descrição'); await b.press('Enter'); await b.sleep(500);
  check('o mesmo por teclado (Enter)', (await writes()).length === 0);
  await b.shot('expense-refused.png');
  await type('Valor', '1.234,56'); await mouse(fieldExpr('Descrição'), 'Descrição'); await b.press('Enter'); await b.sleep(900);
  const exp = (await writes()).find((w) => w.url.endsWith('/transactions/expense'));
  check('depois de corrigir, Enter envia 1234.56', exp?.body.amount === '1234.56', JSON.stringify(exp?.body.amount));

  console.log('--- FIN-008: installments add up');
  await open('/transacoes'); await click('Parcelado'); await choose('Cartão', 'Cartao Ficticio'); await type('Valor total', '1.000,01'); await type('Parcelas', '7'); await setDirect('Categoria', E); await type('Descrição', 'Plano Ficticio');
  await click('Guardar'); await b.sleep(1500);
  const items = (await api.ok('GET', '/transactions?search=Plano%20Ficticio&limit=50')).items;
  const cents = items.reduce((s, t) => s + BigInt(t.amount.replace('-', '').replace('.', '').slice(0, -4)), 0n);
  check('7 prestações somam exatamente 1000,01', items.length === 7 && cents === 100001n, items.length + ' prestações, ' + cents + ' cêntimos');

  console.log('--- UI-027: editing without movements, real clicks');
  await open('/contas'); await mouse(`[...document.querySelectorAll('tr')].find((r) => r.textContent.includes('Parada Ficticia'))?.querySelector('button') && [...[...document.querySelectorAll('tr')].find((r) => r.textContent.includes('Parada Ficticia')).querySelectorAll('button')].find((x) => x.textContent.trim() === 'Editar')`, 'Editar Parada');
  const opening = await state('Saldo inicial'); check('conta sem movimentos: saldo preenchido e válido', opening.valid && opening.value === '1000,00', JSON.stringify(opening));
  await type('Nome', 'Parada Renomeada'); await click('Guardar'); await b.sleep(900);
  let w = (await writes()).find((x) => x.method === 'PATCH');
  const renamed = (await api.ok('GET', '/accounts')).find((a) => a.id === idle);
  check('conta gravada sem reenviar o saldo', renamed.name === 'Parada Renomeada' && w && !('openingBalance' in w.body) && renamed.openingBalance === '1000.000000', JSON.stringify(w?.body));
  await api.ok('POST', '/benefit-cards', { name: 'Parado Ficticio', currency: 'EUR', openingBalance: '50.00', openingBalanceDate: '2026-01-01' });
  await open('/beneficios'); await click('Parado Ficticio'); await click('Editar');
  const mo = await state('Saldo inicial'); check('cartão alimentação sem movimentos: saldo preenchido e válido', mo.valid && mo.value === '50,00', JSON.stringify(mo));
  await type('Nome', 'Refeicao Renomeada'); await click('Guardar'); await b.sleep(900);
  w = (await writes()).find((x) => x.method === 'PATCH');
  check('cartão alimentação gravado sem reenviar o saldo', Boolean(w) && !('openingBalance' in w.body) && (await api.ok('GET', '/benefit-cards')).cards.some((c) => c.name === 'Refeicao Renomeada' && c.openingBalance === '50.000000'), JSON.stringify(w?.body));
  await open('/contas'); await mouse(`[...[...document.querySelectorAll('tr')].find((r) => r.textContent.includes('Parada Renomeada')).querySelectorAll('button')].find((x) => x.textContent.trim() === 'Editar')`, 'Editar'); await type('Saldo inicial', '1.500,25'); await click('Guardar'); await b.sleep(900);
  check('alterar o saldo grava o novo valor', (await api.ok('GET', '/accounts')).find((a) => a.id === idle).openingBalance === '1500.250000');

  console.log('--- prefilled amounts read back as the same number');
  await api.ok('POST', '/transactions/expense', { cardId: card, categoryId: E, amount: '1234.00', currency: 'EUR', date: '2026-11-05', description: 'Compra grande' });
  await open('/cartoes'); await click('Pagar cartão'); await present(fieldExpr('Valor (EUR)'), 'pagar'); await b.sleep(600);
  const due = await state('Valor (EUR)'); const owed = (await api.ok('GET', '/cards/' + card + '/statements')).filter((s) => Number(s.outstanding) > 0).at(-1).outstanding;
  check('pagamento: o valor preenchido é o em dívida, sem separador de milhares', due.valid && due.value.replace(',', '.') === owed.slice(0, -4), JSON.stringify({ due: due.value, owed }));
  await choose('Pagar a partir de', 'Banco Ficticio'); await click('Confirmar pagamento'); await b.sleep(900);
  w = (await writes()).find((x) => x.url.endsWith('/card-payment'));
  check('pagamento enviado igual ao em dívida', w?.body.amount === owed.slice(0, -4), JSON.stringify(w?.body.amount));
  await open('/recorrencias'); await mouse(`[...[...document.querySelectorAll('tr,.card,li')].filter((r) => r.textContent.includes('Renda Ficticia')).at(-1).querySelectorAll('button')].find((x) => x.textContent.trim() === 'Editar')`, 'Editar renda');
  const re = await state('Valor esperado'); check('editar recorrência: «1234,00» preenchido', re.valid && re.value === '1234,00', re.value);

  console.log('--- a historical sub-cent residue is reversed exactly, from the screen');
  const old = (await api.ok('POST', '/benefit-cards', { name: 'Historico Ficticio', currency: 'EUR', openingBalance: '20.00', openingBalanceDate: '2026-01-01' })).id;
  const kept = (await api.ok('POST', '/benefit-cards/' + old + '/purchases', { amount: '4.00', date: '2026-11-12', description: 'Antiga Ficticia', categoryId: E })).id;
  // What the version before D8 could store: only possible straight in the throwaway database.
  execFileSync('docker', ['exec', 'home-erp-test-rem003-pg', 'psql', '-U', 'postgres', '-d', process.env.BROWSER_DB, '-qc', `UPDATE postings SET amount = amount + 0.005 * sign(amount) WHERE "transactionId" = '${kept}'`]);
  await open('/beneficios'); await click('Historico Ficticio'); await click('Estornar');
  check('estorno: o máximo aparece como 4,005', (await b.text()).includes('Máximo: 4,005 EUR'));
  await type('Valor (EUR)', '4,006'); check('estorno: outro valor com 3 casas é recusado no campo', !(await state('Valor (EUR)')).valid);
  await type('Valor (EUR)', '4,005'); check('estorno: o valor exato é aceite no campo', (await state('Valor (EUR)')).valid);
  await click('Registar estorno'); await b.sleep(900);
  const after = (await api.ok('GET', '/benefit-cards/' + old + '/movements')).movements.find((m) => m.transactionId === kept);
  check('estorno do resíduo gravado: nada fica por estornar', after.reversibleAmount === '0.000000', after.reversibleAmount);

  console.log('--- UI-028: large amounts on screen');
  await api.ok('POST', '/transactions/expense', { accountId: bank, categoryId: E, amount: '99999999999999.99', currency: 'EUR', date: '2026-11-10', description: 'GIGANTE' });
  await open('/transacoes'); await type('Pesquisar', 'GIGANTE'); await b.sleep(1500);
  const shown = await js("return [...document.querySelectorAll('main tbody tr')].find((r) => r.textContent.includes('GIGANTE')).querySelector('td.num').textContent");
  check('montante enorme mostrado ao cêntimo', shown.replace(/[^0-9,]/g, '') === '99999999999999,99', shown);

  console.log('--- error note in both themes and at 390 px');
  for (const theme of ['light', 'dark']) {
    await b.theme(theme); await open('/transacoes'); await click('Despesa'); await type('Valor', '1,234'); await b.shot('note-' + theme + '.png');
  }
  await b.viewport(390, 800, true); await open('/transacoes'); await click('Despesa'); await type('Valor', '1,234'); await b.shot('note-narrow.png');
  check('390 px sem deslocamento horizontal da página', await js('return document.documentElement.scrollWidth <= window.innerWidth + 1'));
} catch (error) { console.log('SCRIPT ERROR ' + error.message.slice(0, 1500)); await b.shot('error.png'); results.push(false); }
console.log('exceptions/console errors:', JSON.stringify(b.problems.filter((p) => !p.startsWith('HTTP'))));
console.log('HTTP >= 400 seen:', JSON.stringify(b.problems.filter((p) => p.startsWith('HTTP'))));
await b.close();
console.log(results.filter(Boolean).length + '/' + results.length + ' checks passed');
process.exit(results.every(Boolean) ? 0 : 1);
