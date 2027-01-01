// Percursos de browser reproduzíveis, só com dados sintéticos.
//
//   1. Levante a aplicação sobre uma base DESCARTÁVEL e vazia (ver README.md).
//   2. pnpm test:e2e            (ou: node scripts/e2e/run.mjs http://127.0.0.1:5173)
//
// Cria households fictícios. Recusa qualquer endereço que não seja local.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';

// Links read from the page are followed only when they point at the origin under test (senior review L10-38).
const sameOrigin = (link) => {
  try {
    return new URL(link).origin === new URL(BASE).origin;
  } catch {
    return false;
  }
};
const BASE = process.argv[2] ?? process.env.E2E_BASE ?? 'http://127.0.0.1:5173';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(BASE)) {
  console.error('Recusado: os testes de browser só correm contra uma stack local descartável.');
  process.exit(2);
}
// The suite writes users, movements and settings: the owner must confirm the stack is disposable.
if (process.env.HOME_ERP_CONFIRM_DISPOSABLE_DB !== '1') {
  console.error('Recusado: defina HOME_ERP_CONFIRM_DISPOSABLE_DB=1 para confirmar que a base desta stack pode ser escrita.');
  process.exit(2);
}
const AUDIT = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'audit.js'), 'utf8');
const artifacts = process.env.E2E_ARTIFACTS;
const PASSWORD = 'palavra-passe-de-teste-123';
let passed = 0;
const failures = [];
const ok = (label, condition) => {
  if (condition) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(label);
    console.log(`  FAIL ${label}`);
  }
};
const today = new Date().toISOString().slice(0, 10);
/** Statuses the flows provoke on purpose or that precede login. */
const EXPECTED = [
  /\b(401|200|204) .*\/api\/v1\/auth\/me$/,
  /favicon\.ico$/,
  /\b4\d\d .*\/reversals$/,
  /400 .*\/refunds\/links$/,
  /403 .*\/api\/v1\/people$/,
  /401 .*\/api\/v1\/auth\/(me|login)$/,
  /400 .*\/transactions\/(transfer|card-payment)$/,
];
const unexpected = (list) => list.filter((p) => !EXPECTED.some((re) => re.test(p)));

const b = await openBrowser({ artifacts });
const flow = async (title, fn) => {
  console.log(`\n${title}`);
  const before = b.problems.length;
  try {
    await fn();
    ok('sem exceções, diálogos nativos ou respostas inesperadas', unexpected(b.problems.slice(before)).length === 0);
    for (const p of unexpected(b.problems.slice(before))) console.log(`       ${p}`);
  } catch (error) {
    ok(`percurso concluído — ${error.message}`, false);
  }
};

const api = (calls) =>
  b.evaluate(`(async () => {
  const req = async (method, path, body) => {
    // Routes that record money require an idempotency key (FIN-009).
    if (method === 'POST' && path.startsWith('/finance/transactions/')) body = { idempotencyKey: 'e2e-' + Date.now() + '-' + Math.floor(Math.random() * 1e9), ...body };
    const r = await fetch('/api/v1' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!r.ok) throw new Error(method + ' ' + path + ' ' + r.status + ' ' + text);
    return text ? JSON.parse(text) : null;
  };
  ${calls}
})()`);

await b.goto(BASE);
await api(
  `await req('POST', '/auth/register', { email: 'e2e-${Date.now()}@exemplo.local', password: '${PASSWORD}', displayName: 'Pessoa Ficticia' });`,
);
await api(`
  const account = await req('POST', '/finance/accounts', { name: 'Banco Ficticio', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' });
  const category = (await req('GET', '/finance/categories/flat')).find((c) => c.type === 'EXPENSE' && c.parentId).id;
  await req('POST', '/finance/transactions/expense', { accountId: account.id, categoryId: category, amount: '49.90', currency: 'EUR', date: '${today}', description: 'Debito Telecom Ficticia' });
`);
const isAdmin = (await api(`return await req('GET', '/instance');`)).isInstanceAdmin;

await flow('Cartões alimentação', async () => {
  await b.goto(`${BASE}/beneficios`);
  await b.click('Novo cartão');
  await b.fill('Nome', 'Refeição Ficticia');
  await b.fill('Últimos 4 dígitos', '1234');
  await b.select('Titular', 'Pessoa Ficticia');
  await b.fill('Saldo inicial', '120,00');
  await b.submit('Nome');
  await b.has('Total em benefícios EUR');
  await b.click('Refeição Ficticia');
  await b.click('Registar carregamento');
  await b.fill('Valor (EUR)', '180');
  await b.submit('Valor (EUR)');
  await b.has('300,00');
  await b.click('Registar compra');
  await b.fill('Total da compra', '65');
  await b.fill('Descrição', 'Supermercado ficticio');
  await b.select('Categoria', 'Supermercado');
  await b.check('Pagamento misto');
  ok('o cartão não é oferecido como segundo meio', !(await b.optionsOf('Outro meio')).some((o) => o.includes('Refeição')));
  await b.select('Outro meio', 'Banco Ficticio');
  await b.fill('Valor pago por esse meio', '25');
  await b.submit('Total da compra');
  await b.has('260,00');
  ok('compra mista debita 40 do cartão', true);
  await b.click('Estornar');
  await b.fill('Valor (EUR)', '41');
  await b.submit('Valor (EUR)');
  await b.has('excede o que falta estornar');
  await b.fill('Valor (EUR)', '15');
  await b.submit('Valor (EUR)');
  await b.has('275,00');
  ok('estorno repõe 275 e o excesso é recusado', true);
  await b.has('poder de compra');
  ok('o relatório separa poder de compra de património', (await b.text()).includes('Não é património líquido'));
  await b.click('Anular');
  await b.click('Voltar', { inDialog: true });
  ok('anular pede confirmação num diálogo da aplicação', await b.evaluate(`!document.querySelector('dialog[open]')`));
  await b.shot('beneficios.png');
});

await flow('Contratos: contratado 39,90, debitado 49,90', async () => {
  await b.goto(`${BASE}/contratos`);
  await b.fill('Nome do novo fornecedor', 'Telecom Ficticia');
  await b.submit('Nome do novo fornecedor');
  await b.has('0 contrato(s)');
  await b.click('Novo contrato');
  await b.fill('Nome do contrato', 'Internet Ficticia');
  await b.fill('Valor por período', '39,90');
  await b.fill('Início', '2026-01-01');
  await b.submit('Nome do contrato');
  await b.click('Conferir cobranças');
  await b.select('Débito sem fatura', 'Debito Telecom');
  await b.has('diferença de 10.00 EUR');
  ok('os três níveis explicam a diferença de 10,00', true);
  await b.click('Atualizar «Precisa de atenção»');
  await b.has('1 alerta(s) novo(s)');
  await b.click('Atualizar «Precisa de atenção»');
  await b.has('nada é repetido');
  ok('repetir não cria outro alerta', true);
  await b.shot('contratos.png');
});

await flow('Calendário: evento manual', async () => {
  await b.goto(`${BASE}/calendario`);
  await b.click('Novo evento');
  await b.fill('Título', 'Entrega ficticia do IRS');
  await b.select('Categoria', 'Obrigação fiscal');
  await b.fill('Data (ou primeira data)', today);
  await b.select('Repetição', 'Anual');
  await b.submit('Título');
  await b.click('Entrega ficticia do IRS');
  await b.click('Marcar como concluído');
  await b.waitFor(
    `[...document.querySelectorAll('.calendar__event')].some((e) => e.getAttribute('aria-label').includes('Concluído'))`,
    'evento concluído',
  );
  ok(
    'concluir não cria despesa',
    (await api(`return (await req('GET', '/finance/transactions')).items.filter((t) => t.description.includes('IRS')).length;`)) === 0,
  );
  await b.shot('calendario.png');
});

await flow('Reembolsos: identificar, repartir e desfazer', async () => {
  await api(`
    const account = (await req('GET', '/finance/accounts')).find((a) => a.name === 'Banco Ficticio').id;
    const flat = await req('GET', '/finance/categories/flat');
    const expense = flat.find((c) => c.type === 'EXPENSE' && c.parentId).id;
    const income = flat.find((c) => c.type === 'INCOME' && c.parentId).id;
    for (const [description, amount] of [['Casaco Ficticio', '80.00'], ['Botas Ficticias', '60.00']]) {
      await req('POST', '/finance/transactions/expense', { accountId: account, categoryId: expense, amount, currency: 'EUR', date: '${today}', description });
    }
    await req('POST', '/finance/transactions/income', { accountId: account, categoryId: income, amount: '100.00', currency: 'EUR', date: '${today}', description: 'Devolucao Ficticia' });
  `);
  await b.goto(`${BASE}/transacoes`);
  await b.click('Reembolso de Devolucao Ficticia');
  await b.click('Identificar como reembolso');
  await b.waitFor(
    `[...document.querySelectorAll('input')].some((i) => [...i.labels].some((l) => l.textContent.includes('Casaco')))`,
    'candidatas',
  );
  ok(
    'nenhum valor vem preenchido',
    await b.evaluate(
      `[...document.querySelectorAll('input')].filter((i) => [...i.labels].some((l) => l.textContent.startsWith('Valor a associar'))).every((i) => i.value === '')`,
    ),
  );
  const links = () =>
    api(
      `const t = (await req('GET', '/finance/transactions?search=Devolucao')).items[0]; return (await req('GET', '/finance/transactions/' + t.id + '/finance/refunds'));`,
    );
  ok('pedir sugestões não liga nada', (await links()).links.length === 0);
  await b.fill('Valor a associar a Casaco Ficticio', '80,00');
  await b.fill('Valor a associar a Botas Ficticias', '30,00');
  await b.click('Associar');
  await b.has('excede o que falta identificar');
  ok('acima do recebido é recusado e nada fica ligado', (await links()).links.length === 0);
  await b.fill('Valor a associar a Botas Ficticias', '15,00');
  await b.click('Associar');
  await b.has('Ativa');
  const detail = await links();
  ok('repartido por duas despesas, com 5,00 por identificar', detail.links.length === 2 && detail.unidentified === '5.000000');
  for (const [width, height, mobile] of [
    [1280, 900, false],
    [390, 844, true],
  ]) {
    await b.viewport(width, height, mobile);
    const found = await b.evaluate(AUDIT);
    ok(`painel aberto sem problemas a ${width}px (${found.length})`, found.length === 0);
    for (const line of found) console.log(`       ${line}`);
  }
  await b.viewport(1280, 900);
  await b.shot('reembolsos.png');
  await b.click('Desfazer a ligação com Casaco Ficticio');
  await b.fill('Motivo', 'compra errada');
  await b.click('Desfazer ligação', { inDialog: true });
  await b.has('Desfeita');
  ok('desfazer devolve o valor a «por identificar»', (await links()).unidentified === '85.000000');
  await b.goto(`${BASE}/transacoes`);
  await b.click('Ver reembolsos de Casaco Ficticio');
  await b.has('compra errada');
  ok('o histórico continua acessível na despesa sem ligações ativas', true);
  const report = await api(`return await req('GET', '/finance/reports/monthly?month=${today}');`);
  ok('o relatório separa bruto, reembolsos e líquido', report.refunds !== undefined && report.grossExpenses !== undefined);
});

await flow('Família, perfil e convite', async () => {
  await b.goto(`${BASE}/familia`);
  await b.click('Nova pessoa');
  await b.fill('Nome', 'Par Ficticio');
  await b.submit('Nome');
  await b.has('Sem acesso');
  ok('pessoa sem acesso criada', true);
  await b.goto(`${BASE}/perfil`);
  await b.select('Página inicial', 'Calendário');
  await b.submit('Nome de apresentação');
  await b.has('Guardado.');
  await b.goto(BASE);
  await b.waitFor(`location.pathname === '/calendario'`, 'página inicial preferida');
  await b.click('Dashboard');
  ok('a preferência não prende: o Dashboard continua acessível', (await b.evaluate('location.pathname')) === '/');
  if (!isAdmin) {
    // Not run is a failure of this run, not a pass: the invitations and the guest access were not tested.
    ok('família e convites: base não vazia, passo não correu (exige administrador da instância)', false);
    return;
  }
  await api(`await req('PATCH', '/instance/registration', { open: false });`);
  await b.goto(`${BASE}/familia`);
  await b.select('Para a pessoa', 'Par Ficticio');
  await b.submit('Para a pessoa');
  const link = await b.valueOf('Link do convite');
  if (!sameOrigin(link)) throw new Error('O link do convite não aponta à origem testada; não é aberto.');
  const guest = await openBrowser();
  try {
    await guest.goto(link);
    await guest.has('Convite para');
    await guest.fill('O seu nome', 'Par Com Acesso');
    await guest.fill('Email', `par-${Date.now()}@exemplo.local`);
    await guest.fill('Palavra-passe', PASSWORD);
    await guest.submit('Email');
    await guest.has('Dashboard');
    await guest.goto(`${BASE}/contas`);
    await guest.has('Banco Ficticio');
    ok('com o registo fechado, o convidado entra na mesma casa', true);
    ok('o token sai da barra de endereço', !(await guest.evaluate('location.href')).includes('convite='));
    ok(
      'o convidado não vê Configurações',
      !(await guest.evaluate(`[...document.querySelectorAll('nav a')].some((a) => a.textContent.includes('Configurações'))`)),
    );

    // Read only: the administrator changes it, the guest's open session follows.
    const guestApi = (calls) => guest.evaluate(`(async () => { ${calls} })()`);
    await b.goto(`${BASE}/familia`);
    await b.select('Permissão de Par Com Acesso', 'Só leitura');
    await b.waitFor(
      `[...document.querySelectorAll('select')].some((x) => x.getAttribute('aria-label') === 'Permissão de Par Com Acesso' && x.value === 'VIEWER' && !x.disabled)`,
      'permissão guardada',
    );
    await guest.goto(`${BASE}/contas`);
    await guest.has('só de leitura');
    ok('o convidado vê o aviso e continua a consultar', (await guest.text()).includes('Banco Ficticio'));
    ok(
      'o servidor recusa a escrita',
      (await guestApi(
        `return (await fetch('/api/v1/people', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ displayName: 'Nao Cria' }) })).status;`,
      )) === 403,
    );

    // Recovery: a single-use link, followed in the guest's browser.
    await b.click('Recuperar a palavra-passe de Par Com Acesso');
    await b.click('Criar ligação', { inDialog: true });
    await b.has('Ligação de recuperação');
    const recovery = await b.valueOf('Ligação de recuperação');
    if (!sameOrigin(recovery)) throw new Error('A ligação de recuperação não aponta à origem testada; não é aberta.');
    await guest.goto(recovery);
    await guest.fill('Nova palavra-passe', 'dummy-palavra-passe-recuperada');
    await guest.fill('Repetir a nova', 'dummy-palavra-passe-recuperada');
    await guest.submit('Nova palavra-passe');
    await guest.has('Todas as sessões anteriores terminaram');
    ok('o token de recuperação sai da barra de endereço', !(await guest.evaluate('location.href')).includes('recuperar='));
    const guestEmail = await api(`return (await req('GET', '/members')).find((m) => m.displayName === 'Par Com Acesso').email;`);
    const signIn = () =>
      guestApi(
        `return (await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ${JSON.stringify(guestEmail)}, password: 'dummy-palavra-passe-recuperada' }) })).status;`,
      );
    ok('entra com a palavra-passe nova', (await signIn()) === 200);

    await b.click('Retirar o acesso de Par Com Acesso');
    await b.fill('Motivo', 'ensaio de browser');
    await b.click('Retirar acesso', { inDialog: true });
    await b.has('Acesso retirado');
    ok('a sessão do convidado é recusada no pedido seguinte', (await guestApi(`return (await fetch('/api/v1/auth/me')).status;`)) === 401);
    ok('e não volta a entrar', (await signIn()) === 401);
    await b.click('Restaurar o acesso de Par Com Acesso');
    await b.has('Ativo');
    ok('restaurado, volta a entrar', (await signIn()) === 200);
  } finally {
    await guest.close();
    await api(`await req('PATCH', '/instance/registration', { open: true });`);
  }
});

await flow('Cartões de crédito: saldo a favor, importação e conciliação', async () => {
  await api(`
    const flat = await req('GET', '/finance/categories/flat');
    const expense = flat.find((c) => c.type === 'EXPENSE' && c.parentId).id;
    const card = (await req('POST', '/finance/cards', { name: 'Visa Ficticia', currency: 'EUR', closingDay: 28, dueDay: 8 })).id;
    await req('POST', '/finance/transactions/expense', { cardId: card, categoryId: expense, amount: '100.00', currency: 'EUR', date: '${today}', description: 'Portatil Ficticio' });
  `);
  const cardData = () =>
    api(`
    const card = (await req('GET', '/finance/cards')).find((c) => c.name === 'Visa Ficticia');
    return { card, statements: await req('GET', '/finance/cards/' + card.id + '/statements') };
  `);
  const incomeCategory = await api(
    `return (await req('GET', '/finance/categories/flat')).find((c) => c.type === 'INCOME' && c.parentId).path;`,
  );
  await b.goto(`${BASE}/cartoes`);
  await b.click('Registar devolução');
  await b.fill('Valor devolvido (EUR)', '130,00');
  await b.select('Categoria de receita', incomeCategory);
  await b.fill('Descrição', 'Devolucao na loja ficticia');
  await b.select('Compra devolvida', 'Portatil Ficticio');
  await b.submit('Descrição');
  await b.has('Devolução registada');
  await b.has('Saldo a favor');
  let data = await cardData();
  ok(
    'devolução acima da compra: 30,00 a favor',
    data.card.creditBalance === '30.000000' &&
      data.statements[0].creditCarriedForward === '30.000000' &&
      data.statements[0].outstanding === '0.000000',
  );
  await api(`
    const card = (await req('GET', '/finance/cards')).find((c) => c.name === 'Visa Ficticia').id;
    const expense = (await req('GET', '/finance/categories/flat')).find((c) => c.type === 'EXPENSE' && c.parentId).id;
    await req('POST', '/finance/transactions/expense', { cardId: card, categoryId: expense, amount: '80.00', currency: 'EUR', date: '${today}', description: 'Monitor Ficticio' });
  `);

  const [year, month, day] = today.split('-');
  const csv = `Data;Descricao;Montante\n${day}-${month}-${year};LOJA CARTAO FICTICIA;-5,00\n${day}-${month}-${year};PAGAMENTO FICTICIO;20,00`;
  await b.goto(`${BASE}/importar`);
  await b.select('Conta', 'Visa Ficticia');
  await b.waitFor(`!document.querySelector('#imp-file').disabled`, 'ficheiro ativo');
  await b.evaluate(
    `(() => { const input = document.querySelector('#imp-file'); const transfer = new DataTransfer(); transfer.items.add(new File([${JSON.stringify(csv)}], 'cartao.csv', { type: 'text/csv' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`,
  );
  await b.check('Uma coluna com sinal');
  await b.select('Valor', 'Montante');
  await b.submit('Data');
  await b.has('Sugestão: pagamento');
  ok('a sugestão não vem escolhida', (await b.valueOf('O que é a linha 3')) === '');
  await b.select('O que é a linha 3', 'Pagamento da fatura');
  ok(
    'com a escolha incompleta não se importa',
    await b.evaluate(`[...document.querySelectorAll('button')].find((x) => x.textContent.startsWith('Importar')).disabled`),
  );
  await b.select('Conta de origem da linha 3', 'Banco Ficticio');
  await b.select('Fatura paga pela linha 3', 'Fecho');
  for (const [width, height, mobile] of [
    [1280, 900, false],
    [390, 844, true],
  ]) {
    await b.viewport(width, height, mobile);
    const found = await b.evaluate(AUDIT);
    ok(`pré-visualização do cartão sem problemas a ${width}px (${found.length})`, found.length === 0);
    for (const line of found) console.log(`       ${line}`);
  }
  await b.viewport(1280, 900);
  await b.click('Importar 1 lançamentos');
  await b.has('Importadas: 1');
  data = await cardData();
  ok(
    'a linha confirmada é um pagamento da fatura',
    data.statements[0].paidAmount === '20.000000' && data.statements[0].outstanding === '30.000000',
  );

  await api(`
    const bank = (await req('GET', '/finance/accounts')).find((a) => a.name === 'Banco Ficticio').id;
    const card = (await req('GET', '/finance/cards')).find((c) => c.name === 'Visa Ficticia').accountId;
    const flat = await req('GET', '/finance/categories/flat');
    const expense = flat.find((c) => c.type === 'EXPENSE' && c.parentId).id;
    const income = flat.find((c) => c.type === 'INCOME' && c.parentId).id;
    await req('POST', '/finance/transactions/expense', { accountId: bank, categoryId: expense, amount: '17.00', currency: 'EUR', date: '${today}', description: 'Debito direto ficticio' });
    await req('POST', '/finance/transactions/income', { accountId: card, categoryId: income, amount: '17.00', currency: 'EUR', date: '${today}', description: 'Pagamento recebido ficticio' });
  `);
  await b.goto(`${BASE}/conciliacao`);
  await b.click('Confirmar: é o pagamento da fatura');
  await b.click('Emparelhar');
  await b.has('Não há transferências por emparelhar');
  data = await cardData();
  ok('a conciliação liquida a fatura', data.statements[0].paidAmount === '37.000000' && data.statements[0].outstanding === '13.000000');
  // A transfer to the card is a payment (C9): the form turns into one.
  const refusedTransfer = await b.evaluate(`(async () => {
    const accounts = await (await fetch('/api/v1/finance/accounts')).json();
    const card = (await (await fetch('/api/v1/finance/cards')).json()).find((c) => c.name === 'Visa Ficticia');
    const r = await fetch('/api/v1/finance/transactions/transfer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idempotencyKey: 'e2e-card-transfer', fromAccountId: accounts.find((a) => a.name === 'Banco Ficticio').id, toAccountId: card.accountId, amount: '1.00', currency: 'EUR', date: '${today}', description: 'x' }) });
    return [r.status, (await r.json()).messageCode];
  })()`);
  ok(
    'a API recusa uma transferência para o cartão',
    refusedTransfer[0] === 400 && refusedTransfer[1] === 'TRANSACTION_TRANSFER_TO_CREDIT_CARD',
  );
  await b.goto(`${BASE}/transacoes`);
  await b.click('Transferência');
  await b.select('De', 'Banco Ficticio');
  await b.select('Para', 'Cartão Visa Ficticia');
  await b.has('Pagar o cartão Visa Ficticia');
  ok('a origem escolhida mantém-se', (await b.valueOf('Pagar a partir de')) !== '');
  await b.fill('Valor (EUR)', '20,00');
  await b.submit('Valor (EUR)');
  await b.has('confirme que o excedente');
  data = await cardData();
  ok('acima da dívida sem confirmar: nada é registado', data.statements[0].outstanding === '13.000000');
  await b.check('Aceito pagar a mais');
  for (const [width, height, mobile] of [
    [1280, 900, false],
    [390, 844, true],
  ]) {
    await b.viewport(width, height, mobile);
    const found = await b.evaluate(AUDIT);
    ok(`pagamento aberto sem problemas a ${width}px (${found.length})`, found.length === 0);
    for (const line of found) console.log(`       ${line}`);
  }
  await b.viewport(1280, 900);
  await b.submit('Valor (EUR)');
  await b.waitFor(`!document.body.innerText.includes('Pagar o cartão Visa Ficticia')`, 'pagamento concluído');
  data = await cardData();
  ok('confirmado: fatura paga e 7,00 a favor', data.statements[0].outstanding === '0.000000' && data.card.creditBalance === '7.000000');
  await b.goto(`${BASE}/cartoes`);
  await b.click('Pagar cartão');
  await b.has('Nada em dívida: pagamento antecipado');
  ok('sem dívida, o pagamento é apresentado como antecipado', true);
  await b.click('Ver faturas');
  await b.has('Saldo a favor');
  await b.shot('cartoes.png');
});

await flow('Contas de serviços: regularização pendente', async () => {
  const bill = await api(`
    const account = (await req('GET', '/finance/accounts')).find((a) => a.name === 'Banco Ficticio').id;
    const flat = await req('GET', '/finance/categories/flat');
    const expense = flat.find((c) => c.type === 'EXPENSE' && c.parentId).id;
    const income = flat.find((c) => c.type === 'INCOME' && c.parentId).id;
    const provider = (await req('POST', '/finance/providers', { name: 'Agua Ficticia' })).id;
    const bill = (await req('POST', '/finance/bills', { providerId: provider, periodStart: '2026-10-01', periodEnd: '2026-10-31', issueDate: '2026-11-01', dueDate: '2026-11-10', totalAmount: '50.00', currency: 'EUR' })).id;
    const debit = (await req('POST', '/finance/transactions/expense', { accountId: account, categoryId: expense, amount: '50.00', currency: 'EUR', date: '${today}', description: 'Agua Ficticia debito' })).id;
    await req('POST', '/finance/bills/' + bill + '/payments', { transactionId: debit });
    const credit = (await req('POST', '/finance/transactions/income', { accountId: account, categoryId: income, amount: '20.00', currency: 'EUR', date: '${today}', description: 'Agua Ficticia devolucao' })).id;
    await req('POST', '/finance/refunds/links', { creditTransactionId: credit, allocations: [{ expenseTransactionId: debit, amount: '20.00' }] });
    return bill;
  `);
  const standing = () => api(`return await req('GET', '/finance/bills/${bill}/settlement');`);
  await b.goto(`${BASE}/servicos`);
  await b.select('Fornecedor', 'Agua Ficticia');
  await b.click('Regularização pendente na fatura');
  await b.has('nenhuma dívida nova é assumida');
  ok('pendente: nada fica em dívida', (await standing()).outstanding === '0.000000');
  for (const [width, height, mobile] of [
    [1280, 900, false],
    [390, 844, true],
  ]) {
    await b.viewport(width, height, mobile);
    const found = await b.evaluate(AUDIT);
    ok(`aviso sem problemas a ${width}px (${found.length})`, found.length === 0);
    for (const line of found) console.log(`       ${line}`);
  }
  await b.viewport(1280, 900);
  await b.shot('regularizacao.png');
  await b.click('O valor volta a estar em dívida');
  await b.click('Confirmar', { inDialog: true });
  await b.has('Volta a estar em dívida ·');
  ok('confirmado: 20,00 voltam a estar em dívida', (await standing()).outstanding === '20.000000');
  await b.click('Anular a decisão');
  await b.fill('Motivo', 'engano');
  await b.click('Anular decisão', { inDialog: true });
  await b.has('Anulada: engano');
  ok('anulada: volta a ficar pendente', (await standing()).pending === '20.000000');
});

await flow('Teclado', async () => {
  await b.viewport(1280, 900);
  await b.goto(`${BASE}/contas`);
  await b.has('Banco Ficticio');
  const visited = [];
  let invisible = 0;
  for (let i = 0; i < 24; i++) {
    await b.press('Tab');
    const focus = await b.evaluate(
      `(() => { const e = document.activeElement; if (!e || e === document.body) return null; const s = getComputedStyle(e); return { text: (e.textContent || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 40), ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 }; })()`,
    );
    if (!focus) continue;
    visited.push(focus.text);
    if (!focus.ring) invisible++;
  }
  ok('Tab percorre a navegação', visited.includes('Dashboard') && visited.includes('Contas'));
  ok('o foco é sempre visível', invisible === 0);
  await b.viewport(390, 844, true);
  await b.goto(`${BASE}/contas`);
  await b.has('Banco Ficticio');
  const expanded = () => b.evaluate(`document.querySelector('.nav-toggle').getAttribute('aria-expanded')`);
  await b.evaluate(`document.querySelector('.nav-toggle').focus()`);
  await b.press('Enter');
  ok('telemóvel: o menu abre com Enter', (await expanded()) === 'true');
  await b.press('Tab');
  await b.press('Escape');
  ok('telemóvel: Escape fecha o menu', (await expanded()) === 'false');
  await b.viewport(1280, 900);
  await b.goto(`${BASE}/beneficios`);
  await b.click('Refeição Ficticia');
  await b.click('Arquivar');
  let escaped = 0;
  for (let i = 0; i < 6; i++) {
    await b.press('Tab');
    if (!(await b.evaluate(`document.activeElement === document.body || Boolean(document.activeElement.closest('dialog'))`))) escaped++;
  }
  ok('o foco fica dentro do diálogo', escaped === 0);
  await b.press('Escape');
  await b.sleep(300);
  ok(
    'Escape cancela o diálogo sem arquivar',
    await b.evaluate(
      `!document.querySelector('dialog[open]') && [...document.querySelectorAll('button')].some((x) => x.textContent === 'Arquivar')`,
    ),
  );
});

const PAGES = [
  '/',
  '/atencao',
  '/calendario',
  '/transacoes',
  '/importar',
  '/conciliacao',
  '/contas',
  '/cartoes',
  '/beneficios',
  '/investimentos',
  '/recorrencias',
  '/servicos',
  '/contratos',
  '/orcamento',
  '/relatorio',
  '/relatorio-anual',
  '/familia',
  '/perfil',
  '/regras',
  '/cambio',
  '/configuracoes/backup',
  '/configuracoes/utilizadores',
];
for (const scheme of ['light', 'dark']) {
  for (const [width, height, mobile] of [
    [1280, 900, false],
    [390, 844, true],
  ]) {
    console.log(`\nAcessibilidade e layout: ${PAGES.length} páginas, ${width}px, tema ${scheme === 'dark' ? 'escuro' : 'claro'}`);
    await b.theme(scheme);
    await b.viewport(width, height, mobile);
    const report = [];
    for (const page of PAGES) {
      const before = b.problems.length;
      await b.goto(BASE + page);
      await b
        .waitFor(`document.querySelector('h1') && !document.body.innerText.includes('A carregar')`, `carregar ${page}`)
        .catch((e) => report.push(`${page}: ${e.message.split('\n')[0]}`));
      for (const p of await b.evaluate(AUDIT)) report.push(`${page}: ${p}`);
      // The development stack has no backup agent (503), and a non-admin is refused
      // the backup status (403). Both are the documented answers, not defects.
      const known = (x) => /503 .*\/backup\//.test(x) || (!isAdmin && /403 .*\/backup\//.test(x));
      for (const p of unexpected(b.problems.slice(before)).filter((x) => !known(x))) report.push(`${page}: ${p}`);
      if (page === '/calendario' && mobile && scheme === 'dark') await b.shot('calendario-telemovel.png');
    }
    for (const line of report) console.log(`       ${line}`);
    ok(`sem problemas (${report.length})`, report.length === 0);
  }
}

await b.close();
console.log(`\n${passed} verificações passaram, ${failures.length} falhas — percursos de browser`);
process.exit(failures.length ? 1 : 0);
