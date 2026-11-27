// U3: response lost after the server saved: is there a message, and does a second submit duplicate?
// Fresh empty database. arg: API base URL. Control forms: benefit top-up and card payment (idempotency keys).
import { main, evidence, today, addDays } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const d = today();
  const acc = await s.account('Conta Ordem', { openingBalance: '10000.00' });
  await s.account('Conta Poupanca', { type: 'SAVINGS' });
  const card = await s.post('/cards', { name: 'Cartao Base', currency: 'EUR', closingDay: 25, dueDay: 8 });
  await s.post('/transactions/expense', { cardId: card.id, categoryId: s.leaf('EXPENSE').id, amount: '500.00', currency: 'EUR', date: addDays(d, -45), description: 'Compra antiga' });
  const provider = await s.post('/providers', { name: 'Fornecedor Base', serviceType: 'electricity', country: 'PT' });
  await s.post('/benefit-cards', { name: 'Refeicao', currency: 'EUR', openingBalance: '100.00', openingBalanceDate: addDays(d, -10) });
  await ui.login();

  const txCount = async (description) => (await s.get(`/transactions?limit=200&search=${encodeURIComponent(description)}`)).items.length;
  const named = async (path, name, key = 'name') => (await s.get(path)).filter((x) => x[key] === name).length;
  const expenseCategory = ' / ';
  const scenarios = [
    { id: 'despesa', page: 'Transações', submit: 'Guardar', scope: 'main form', count: () => txCount('U3 despesa'),
      open: async () => { await ui.click('Despesa', { scope: '.page-header' }); await ui.type('Valor', '10,00'); await ui.type('Descrição', 'U3 despesa'); await ui.choose('Categoria', expenseCategory); await ui.choose('Pago com', 'Conta Ordem'); } },
    { id: 'receita', page: 'Transações', submit: 'Guardar', scope: 'main form', count: () => txCount('U3 receita'),
      open: async () => { await ui.click('Receita', { scope: '.page-header' }); await ui.type('Valor', '11,00'); await ui.type('Descrição', 'U3 receita'); await ui.choose('Categoria', ' / ', 'main form'); await ui.choose('Conta', 'Conta Ordem', 'main form'); } },
    { id: 'transferencia', page: 'Transações', submit: 'Guardar', scope: 'main form', count: () => txCount('U3 transf'),
      open: async () => { await ui.click('Transferência', { scope: '.page-header' }); await ui.choose('De', 'Conta Ordem', 'main form'); await ui.choose('Para', 'Conta Poupanca', 'main form'); await ui.type('Valor enviado', '12,00'); await ui.type('Descrição', 'U3 transf', 'main form'); } },
    { id: 'parcelado', page: 'Transações', submit: 'Guardar', scope: 'main form', count: () => txCount('U3 parcelas'),
      open: async () => { await ui.click('Parcelado', { scope: '.page-header' }); await ui.choose('Cartão', 'Cartao Base', 'main form'); await ui.type('Valor total', '90,00'); await ui.type('Parcelas', '3', 'main form'); await ui.choose('Categoria', ' / ', 'main form'); await ui.type('Descrição', 'U3 parcelas', 'main form'); } },
    { id: 'conta', page: 'Contas', submit: 'Criar conta', count: () => named('/accounts', 'U3 conta'),
      open: async () => { await ui.click('Nova conta'); await ui.type('Nome', 'U3 conta'); await ui.type('Saldo inicial', '250,00'); } },
    { id: 'cartao', page: 'Cartões de crédito', submit: 'Criar cartão', count: () => named('/cards', 'U3 cartao'),
      open: async () => { await ui.click('Novo cartão'); await ui.type('Nome', 'U3 cartao'); } },
    { id: 'fornecedor', page: 'Contas de serviços', submit: 'Criar fornecedor', count: () => named('/providers', 'U3 fornecedor'),
      open: async () => { await ui.click('Novo fornecedor'); await ui.type('Nome', 'U3 fornecedor'); } },
    { id: 'fatura', page: 'Contas de serviços', submit: 'Registar fatura', scope: 'main form', count: async () => (await s.get(`/bills/history/${provider.id}`)).length,
      open: async () => { await ui.choose('Fornecedor', 'Fornecedor Base'); await ui.sleep(500); await ui.click('Registar fatura'); await ui.set('Início do período', addDays(d, -30)); await ui.set('Fim do período', d); await ui.type('Total', '33,00'); } },
    { id: 'recorrencia', page: 'Recorrências', submit: 'Criar recorrência', count: () => named('/recurring', 'U3 recorrencia'),
      open: async () => { await ui.click('Nova recorrência'); await ui.type('Nome', 'U3 recorrencia'); await ui.type('Valor esperado', '44,00'); } },
    { id: 'orcamento', page: 'Orçamento', submit: 'Guardar limite', count: async () => (await s.get(`/budgets/status?month=${d.slice(0, 7)}-15`)).byCurrency.flatMap((c) => c.lines).length,
      open: async () => { await ui.click('Novo limite'); await ui.choose('Categoria de despesa', ' / '); await ui.type('Limite', '55,00'); } },
    { id: 'regra', page: 'Regras', submit: 'Criar regra', count: async () => (await s.get('/categorization/rules')).filter((r) => r.pattern.toLowerCase() === 'u3 regra').length,
      open: async () => { await ui.type('Texto', 'U3 regra'); await ui.choose('Categoria', ' / ', 'main form'); } },
    { id: 'cambio', page: 'Câmbio', submit: 'Registar taxa', count: async () => (await s.get('/exchange-rates')).length,
      open: async () => { await ui.type('Taxa', '0,1650'); await ui.type('Fonte', 'U3 fonte'); } },
    { id: 'evento', page: 'Calendário', submit: 'Guardar', scope: 'main form', count: async () => (await s.get(`/calendar?from=${d}&to=${addDays(d, 5)}`)).events?.filter((e) => e.title === 'U3 evento').length,
      open: async () => { await ui.click('Novo evento'); await ui.type('Título', 'U3 evento'); await ui.set('Data (ou primeira data)', addDays(d, 1)); } },
    { id: 'pessoa', page: 'Família', submit: 'Guardar', scope: 'main form', count: () => named('/people', 'U3 pessoa', 'displayName'),
      open: async () => { await ui.click('Nova pessoa'); await ui.type('Nome', 'U3 pessoa', 'main form'); } },
    { id: 'CONTROLO-carregamento', page: 'Cartões alimentação', submit: 'Registar carregamento', scope: 'main form', count: async () => (await s.get('/benefit-cards')).cards[0].balance,
      open: async () => { await ui.click('Refeicao', { scope: 'main table' }); await ui.click('Registar carregamento'); await ui.type('Valor', '20,00', 'main form'); } },
    { id: 'CONTROLO-pagar-cartao', page: 'Transações', submit: 'Confirmar pagamento', count: async () => (await s.get('/transactions?limit=200&kind=CARD_PAYMENT')).items.length,
      open: async () => { await ui.click('Transferência', { scope: '.page-header' }); await ui.choose('Para', 'Cartão Cartao Base', 'main form'); await ui.sleep(800); await ui.choose('Pagar a partir de', 'Conta Ordem'); await ui.type('Valor (EUR)', '15,00'); } },
  ];

  const only = process.env.ONLY?.split(',');
  const results = [];
  for (const sc of scenarios.filter((x) => !only || only.includes(x.id))) {
    const row = { id: sc.id };
    try {
      await ui.go('/');
      await ui.nav(sc.page);
      await sc.open();
      row.before = await sc.count();
      const baseline = await ui.messages();
      const rule = ui.proxy.fault('POST', /.*/, 'cut-after');
      if (sc.id === 'orcamento') { ui.proxy.clearFaults(); ui.proxy.fault('PUT', /.*/, 'cut-after'); }
      const since = ui.proxy.log.length;
      const state = async () => ({
        newMessages: (await ui.messages()).filter((m) => !baseline.includes(m)),
        submit: await ui.buttonState(sc.submit, sc.scope),
        count: await sc.count(),
      });
      await ui.click(sc.submit, { scope: sc.scope, wait: 1800 });
      row.first = await state();
      if (sc.id === 'despesa') await ui.shot('u3-despesa-sem-mensagem.png');
      if (row.first.submit && !row.first.submit.disabled) {
        await ui.click(sc.submit, { scope: sc.scope, wait: 1800 });
        row.second = await state();
      }
      row.requests = ui.proxy.mutations(since).map((e) => `${e.method} ${e.url.replace('/api/v1', '').replace(/[0-9a-f-]{36}/g, ':id')} upstream=${e.upstream} fault=${e.fault ?? '-'}`);
      void rule;
    } catch (error) {
      row.harnessError = String(error.message).split('\n')[0];
    }
    ui.proxy.clearFaults();
    results.push(row);
    console.log(JSON.stringify(row));
  }
  // Control for the message: the request never reaches the server.
  await ui.go('/'); await ui.nav('Transações');
  await scenarios[0].open();
  ui.proxy.fault('POST', /expense/, 'cut-before');
  const baseline = await ui.messages();
  await ui.click('Guardar', { scope: 'main form', wait: 1500 });
  const offline = { newMessages: (await ui.messages()).filter((m) => !baseline.includes(m)), count: await scenarios[0].count() };
  console.log(JSON.stringify({ cutBeforeExpense: offline }));
  evidence(`U3${only ? '-partial' : ''}.json`, { results, cutBeforeExpense: offline });
  const despesa = results.find((r) => r.id === 'despesa');
  return Boolean(despesa?.second && despesa.first.newMessages.length === 0 && despesa.second.count === 2);
}, { shots: '.', timeoutMs: 200_000 });
