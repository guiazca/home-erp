// U6, concurrent variant: the gateway answers 504 while the API is STILL processing. Env DBNAME (psql lock).
// Run with: DBNAME=u6c node lib/run.mjs harness/U6-concurrent.mjs u6c
import { main, evidence, today } from '../lib/harness.mjs';

await main(async (s, ui) => {
  const d = today();
  const out = {};
  const cat = s.leaf('EXPENSE', 3);
  const importCount = async () => (await s.get('/transactions?limit=200')).items.length;
  await ui.login();

  const prepare = async (accountName, tag) => {
    await s.account(accountName);
    await ui.go('/'); await ui.nav('Importar', 1200);
    await ui.choose('Conta', accountName);
    const csv = `Data;Descricao;Valor\n${d};${tag} um;-10.00\n${d};${tag} dois;-20.00\n`;
    await ui.run(`const i = document.querySelector('#imp-file'); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(csv)}], '${tag}.csv', { type: 'text/csv' })); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true }))`);
    await ui.sleep(800);
    await ui.choose('Formato da data', 'Ano-Mês-Dia', 'main form');
    await ui.run(`all('main form input[type=radio]').find((e) => nameOf(e).includes('Uma coluna com sinal')).click()`);
    await ui.sleep(300);
    await ui.run(`setValue(document.querySelector('#map-date'), 'Data'); setValue(document.querySelector('#map-desc'), 'Descricao'); setValue(document.querySelector('#map-amount'), 'Valor'); setValue(document.querySelector('#map-decimal'), '.')`);
    await ui.click('Analisar ficheiro', { wait: 1800 });
    for (const line of await ui.run(`return all('main table input[type=checkbox]').map((e) => nameOf(e))`)) {
      const n = line.replace(/\D+/g, '');
      await ui.run(`const c = field('Importar linha ${n}'); if (!c.checked) c.click()`); await ui.sleep(200);
      await ui.choose(`Categoria da linha ${n}`, cat.path);
    }
  };
  const state = async () => ({
    messages: await ui.messages(),
    button: await ui.run(`const b = all('main button').find((e) => /^(Importar \\d+|A importar)/.test(nameOf(e))); return b ? { name: nameOf(b), disabled: b.disabled } : null`),
    step: (await ui.run(`return !!document.querySelector('#imp-file')`)) ? 'upload' : 'preview',
  });
  const click = () => ui.run(`all('main button').find((e) => /^Importar \\d+/.test(nameOf(e))).click()`);
  const scenario = async (key, accountName, mode, delayMs) => {
    await prepare(accountName, key);
    const before = await importCount();
    const since = ui.proxy.log.length;
    ui.proxy.fault('POST', /\/confirm$/, mode, { delayMs });
    await click();
    await ui.sleep(300);
    const row = { whilePending: await state() };
    await ui.sleep(delayMs + 1500);
    row.first = { ...(await state()), createdSoFar: (await importCount()) - before };
    await ui.shot(`u6-${key}-primeiro.png`);
    if (row.first.button && !row.first.button.disabled) {
      await click();
      await ui.sleep(2500);
      row.second = { ...(await state()), createdSoFar: (await importCount()) - before };
      await ui.shot(`u6-${key}-segundo.png`);
    }
    row.requests = ui.proxy.mutations(since).filter((e) => e.url.endsWith('/confirm')).map((e) => ({ upstream: e.upstream, fault: e.fault, response: e.response }));
    ui.proxy.clearFaults();
    out[key] = row;
    console.log(key, JSON.stringify(row));
  };

  // Gateway time-out while the API is STILL working (stalled with the import advisory lock, held via psql).
  const { spawn } = await import('node:child_process');
  const accountName = 'Conta Lenta';
  await prepare(accountName, 'lenta');
  const account = (await s.get('/accounts')).find((a) => a.name === accountName);
  const holder = spawn('docker', ['exec', '-i', 'home-erp-qa-xui-pg', 'psql', '-U', 'qa', '-d', process.env.DBNAME, '-qAt'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const locked = new Promise((ok) => holder.stdout.on('data', (b) => { if (String(b).includes('LOCKED')) ok(); }));
  holder.stdin.write(`select pg_advisory_lock(hashtext('import:${account.id}'));\nselect 'LOCKED';\n`);
  await locked;
  const before = await importCount();
  const since = ui.proxy.log.length;
  const row = {};
  try {
    ui.proxy.fault('POST', /\/confirm$/, 'html504-early', { delayMs: 1500 });
    await click(); await ui.sleep(2800);
    row.first = { ...(await state()), createdSoFar: (await importCount()) - before };
    await click(); await ui.sleep(1500);
    row.secondWhileStalled = { ...(await state()), createdSoFar: (await importCount()) - before };
  } finally {
    holder.stdin.end();   // releases the lock: both confirmations run now
  }
  await ui.sleep(3000);
  row.final = { ...(await state()), createdSoFar: (await importCount()) - before };
  await ui.shot('u6-lenta-final.png');
  row.requests = ui.proxy.mutations(since).filter((e) => e.url.endsWith('/confirm')).map((e) => ({ upstream: e.upstream, fault: e.fault, response: e.response }));
  console.log('lenta', JSON.stringify(row));
  evidence('U6-concorrente.json', row);
  return false;
}, { shots: '.' });
