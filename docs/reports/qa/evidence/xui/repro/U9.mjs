// U9: when a read fails (HTTP 500), screens show it as "there is no data". Only the primary endpoint of each
// screen fails; data exists for it. Fresh empty database. arg: API base URL.
import { main, evidence, today, addDays } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const d = today();
  const acc = await s.account('Conta Existente');
  await s.account('Conta B', { type: 'SAVINGS' });
  const card = await s.post('/cards', { name: 'Cartao Existente', currency: 'EUR', closingDay: 25, dueDay: 8 });
  await s.post('/transactions/expense', { accountId: acc.id, categoryId: s.leaf('EXPENSE').id, amount: '40.00', currency: 'EUR', date: d, description: 'Despesa existente' });
  await s.post('/transactions/income', { accountId: (await s.get('/accounts')).find((a) => a.name === 'Conta B').id, categoryId: s.leaf('INCOME').id, amount: '40.00', currency: 'EUR', date: d, description: 'Receita existente' });
  const provider = await s.post('/providers', { name: 'Fornecedor Existente', serviceType: 'water', country: 'PT' });
  await s.post('/bills', { providerId: provider.id, periodStart: addDays(d, -40), periodEnd: addDays(d, -10), issueDate: addDays(d, -9), dueDate: d, totalAmount: '12.00', currency: 'EUR' });
  await s.post('/contracts', { providerId: provider.id, name: 'Contrato Existente', currency: 'EUR', startDate: addDays(d, -90), frequency: 'MONTHLY' });
  await s.post('/recurring', { name: 'Recorrencia Existente', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 28, startDate: d, expectedAmount: '9.00' });
  await s.post('/categorization/rules', { pattern: 'existente', matchType: 'CONTAINS', categoryId: s.leaf('EXPENSE').id });
  await s.post('/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.165', referenceDate: d, source: 'sintetica' });
  await s.post('/benefit-cards', { name: 'Vale Existente', currency: 'EUR', openingBalance: '10.00', openingBalanceDate: d });
  await s.client.put('/budgets/limits', { month: `${d.slice(0, 7)}-15`, categoryId: s.leaf('EXPENSE').id, currency: 'EUR', plannedAmount: '100.00' });
  const preview = await s.post('/imports', { accountId: acc.id, filename: 'x.csv', content: `Data;Descricao;Valor\n${d};Linha;-1.00\n`, mapping: { date: 'Data', description: 'Descricao', amount: 'Valor', dateFormat: 'ISO', decimalSeparator: '.' } });
  await s.post('/imports/' + preview.batchId + '/confirm', { selections: [{ recordId: preview.records[0].id, categoryId: s.leaf('EXPENSE').id }] });
  await ui.login();

  const screens = [
    ['/', /dashboard\/summary/], ['/atencao', /\/inbox(\?|$)/], ['/calendario', /\/calendar\?/], ['/transacoes', /\/transactions\?/],
    ['/importar', /\/imports$/], ['/conciliacao', /transfers\/candidates/], ['/contas', /\/accounts$/], ['/cartoes', /\/cards$/],
    ['/beneficios', /\/benefit-cards($|\?)/], ['/investimentos', /\/investments\//], ['/recorrencias', /\/recurring$/],
    ['/servicos', /\/providers$/], ['/servicos', /bills\/history/, 'servicos-historico'], ['/contratos', /\/contracts$/], ['/orcamento', /budgets\/status/],
    ['/relatorio', /reports\//], ['/relatorio-anual', /reports\//], ['/familia', /\/people$/], ['/regras', /categorization\/rules/],
    ['/cambio', /exchange-rates$/], ['/configuracoes/utilizadores', /instance|admin|users|access/], ['/configuracoes/backup', /\/backup/],
  ];
  const results = [];
  for (const [route, endpoint, label] of screens) {
    ui.proxy.clearFaults();
    // The session check, the menu badge and the maintenance poll keep working.
    const rule = ui.proxy.fault('GET', route.startsWith('/configuracoes/utilizadores') ? /\/api\/v1\/(?!auth\/me|maintenance|inbox\/counts|instance$).*(users|access|settings)/ : endpoint, '500-before', { times: 50 });
    const since = ui.proxy.log.length;
    await ui.go(route);
    await ui.sleep(4500);          // React Query retries twice (1 s + 2 s)
    const messages = await ui.messages();
    const text = await ui.text();
    const failed = ui.proxy.log.slice(since).filter((e) => e.fault).map((e) => e.url.split('?')[0].replace('/api/v1', ''));
    const row = { screen: label ?? route, failedRequests: failed.length, failed: [...new Set(failed)], errorShown: messages.some((m) => /falha sintética|não foi possível|erro/i.test(m)), messages, text: text.slice(0, 2500) };
    void rule;
    results.push(row);
    console.log(JSON.stringify({ screen: row.screen, failed: row.failed, errorShown: row.errorShown, text: row.text.slice(0, 330), end: row.text.slice(-160) }));
    if (['/', '/contas', '/transacoes'].includes(row.screen)) await ui.shot(`u9-${row.screen.replace(/\//g, '') || 'dashboard'}.png`);
  }
  evidence('U9.json', results);
  const accounts = results.find((r) => r.screen === '/contas');
  return accounts.failedRequests > 0 && !accounts.errorShown && /Ainda não há contas/.test(accounts.text);
}, { shots: '.', timeoutMs: 220_000 });
