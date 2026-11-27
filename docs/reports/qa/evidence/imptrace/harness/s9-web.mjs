// S9: what the web screen itself does. One headless Chrome (offline controller), closed in `finally`.
// Run with TMPDIR inside the auditor folder so the throwaway Chrome profile stays there.
// usage: TMPDIR=<area>/tmp node s9-web.mjs      (API on 127.0.0.1:3350, database `trc`)
import { createServer, request as httpRequest } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, extname, normalize } from 'node:path';
import { openBrowser } from '$SP/lib/browser-offline.mjs';
import { session, categories, bank, creditCard, mealCard, upload, confirm, select, postingsOf, db, must, tag, MAP } from './lib.mjs';

const DIST = '<repo>/apps/web/dist';
const EV = new URL('../evidence/web/', import.meta.url).pathname;
const PORT = 3351;
const only = process.env.ONLY?.split(',');
const TMP = process.env.TMPDIR ?? '';
if (!TMP.includes('/agents/imptrace/')) throw new Error('set TMPDIR inside the auditor folder');

// ---- static server + API proxy; records the import requests exactly as the screen sends them.
let seen = [];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.map': 'application/json' };
const server = createServer((req, res) => {
  if (req.url.startsWith('/api/') || req.url.startsWith('/health/')) {
    const chunks = [];
    req.on('data', (d) => chunks.push(d));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const up = httpRequest({ host: '127.0.0.1', port: 3350, method: req.method, path: req.url, headers: req.headers }, (r) => {
        const out = [];
        r.on('data', (d) => out.push(d));
        r.on('end', () => {
          const answer = Buffer.concat(out);
          if (req.url.startsWith('/api/v1/imports')) {
            let parsed = null; let reply = null;
            try { parsed = body.length ? JSON.parse(body) : null; } catch { /* ignore */ }
            try { reply = JSON.parse(answer); } catch { /* ignore */ }
            seen.push({ method: req.method, url: req.url, status: r.statusCode, body: parsed, reply });
          }
          res.writeHead(r.statusCode, r.headers);
          res.end(answer);
        });
      });
      up.on('error', () => { res.writeHead(502); res.end(); });
      up.end(body);
    });
    return;
  }
  let file = normalize(join(DIST, decodeURIComponent(req.url.split('?')[0])));
  if (!file.startsWith(DIST) || !existsSync(file) || !statSync(file).isFile()) file = join(DIST, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
const WEB = `http://127.0.0.1:${PORT}`;

const c = await session();
const cats = await categories(c);
const flat = must(await c.get('/categories/flat'), 'flat');
const leafPath = (id) => flat.find((x) => x.id === id).path;
const results = {};
const active = (acc) => postingsOf(acc).filter((p) => p.status !== 'CANCELLED');
const accountName = async (id) => must(await c.get('/accounts'), 'accounts').find((a) => a.id === id).name;
const confirms = () => seen.filter((s) => s.url.endsWith('/confirm'));
const creates = () => seen.filter((s) => s.method === 'POST' && s.url === '/api/v1/imports');
const csvOf = (...rows) => `date,description,amount\n${rows.join('\n')}\n`;

let b;
try {
  b = await openBrowser({ artifacts: EV });
  await b.goto(WEB);
  // Login through the page's own origin (synthetic owner created by the harness).
  await b.fill('Email', 'trc-owner@exemplo.local');
  await b.fill('Palavra-passe', 'synthetic-passphrase-trc-001');
  await b.submit('Email');
  await b.has('Importar');

  // ---- network check of my own Chrome, once, while it is running.
  {
    const ps = execFileSync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    const pids = ps.split('\n').filter((l) => l.includes(TMP.replace(/\/$/, '')) && /Chrome/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
    let lsof = '';
    try { lsof = execFileSync('lsof', ['-nP', '-i', '-a', '-p', pids.join(',')], { encoding: 'utf8' }); } catch (e) { lsof = e.stdout ?? ''; }
    const lines = lsof.split('\n').filter((l) => l && !l.startsWith('COMMAND'));
    const nonLoopback = lines.filter((l) => {
      const name = l.trim().split(/\s+/).slice(8).join(' ');
      return !name.split('->').every((end) => /^(127\.0\.0\.1|\[::1\]|localhost):/.test(end.trim()));
    });
    results.chromeNetwork = { chromePids: pids.length, sockets: lines.length, nonLoopback };
    writeFileSync(join(EV, 'chrome-lsof.txt'), `pids: ${pids.join(',')}\n${lsof}`);
    console.log('chrome network:', JSON.stringify(results.chromeNetwork));
  }

  const pickFile = (selector, name, bytes) => b.evaluate(`(() => { const input = document.querySelector(${JSON.stringify(selector)}); const t = new DataTransfer(); t.items.add(new File([new Uint8Array(${JSON.stringify([...bytes])})], ${JSON.stringify(name)}, { type: 'text/csv' })); input.files = t.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const open = async (accountId) => {
    await b.goto(`${WEB}/importar`);
    await b.select('Conta', await accountName(accountId));
    await b.waitFor(`!document.querySelector('#imp-file').disabled`, 'file input enabled');
  };
  const load = (content, name = 'sintetico.csv', encoding = 'utf8') => pickFile('#imp-file', name, Buffer.from(content, encoding));
  const mapSingle = async ({ ref } = {}) => {
    await b.has('Indicar o que é cada coluna');
    await b.check('Uma coluna com sinal');
    await b.select('Valor', 'amount');
    await b.select('Formato da data', 'Ano-Mês-Dia');
    await b.select('Separador decimal', 'Ponto');
    if (ref) await b.select('Identificador do banco', ref);
  };
  const analyse = async () => { await b.click('Analisar ficheiro'); await b.has('Rever antes de gravar'); };
  const rows = () => b.evaluate(`[...document.querySelectorAll('table tbody tr')].map((tr) => { const cells = [...tr.querySelectorAll('td')]; const box = tr.querySelector('input[type=checkbox]'); return { checked: box ? box.checked : null, cells: cells.slice(1, 6).map((td) => td.innerText.trim().replace(/\\s+/g, ' ')) }; })`);
  const tick = (line) => b.check(`Importar linha ${line}`);
  const category = (line, id = cats.expense) => b.select(`Categoria da linha ${line}`, leafPath(id));
  const importButton = () => b.evaluate(`(() => { const x = [...document.querySelectorAll('button')].find((e) => /^Importar \\d+/.test(e.textContent.trim())); return x ? { text: x.textContent.trim(), disabled: x.disabled } : null; })()`);
  const doImport = async () => { await b.click(`${(await importButton()).text}`); await b.has('Importadas:'); return b.evaluate(`document.querySelector('.alert')?.innerText ?? ''`); };
  const sentLines = (request) => {
    const preview = [...seen].reverse().find((s) => s.reply?.batchId && request.url.includes(s.reply.batchId));
    return request.body.selections.map((s) => ({ line: preview?.reply.records.find((r) => r.id === s.recordId)?.lineNumber, verdict: preview?.reply.records.find((r) => r.id === s.recordId)?.verdict, separateMovement: s.separateMovement ?? false, cardLine: s.cardLine ?? null }));
  };
  const scenario = async (name, fn) => {
    if (only && !only.includes(name)) return;
    seen = [];
    const before = b.problems.length;
    try { results[name] = await fn(); } catch (error) { results[name] = { harnessError: error.message.slice(0, 900) }; await b.shot(`${name}-error.png`); }
    results[name].browserProblems = b.problems.slice(before).filter((p) => !/auth\/me|favicon/.test(p)).slice(0, 6);
    console.log(`\n== ${name}\n${JSON.stringify(results[name])}`);
    appendFileSync(join(EV, 'import-requests.jsonl'), seen.map((s) => JSON.stringify({ scenario: name, method: s.method, url: s.url, status: s.status, request: s.body ? { ...s.body, content: s.body.content ? `<${s.body.content.length} chars>` : undefined } : null, reply: s.reply?.records ? { batchId: s.reply.batchId, records: s.reply.records.length } : s.reply })).join('\n') + (seen.length ? '\n' : ''));
  };

  // W1 — TRC-004 through the screen: two identical lines, order of ticking.
  await scenario('W1-order-of-ticking', async () => {
    const out = {};
    const content = csvOf('2026-10-01,Cafe,-2.50', '2026-10-01,Cafe,-2.50');
    for (const [label, steps] of [['top-then-bottom', [2, 3]], ['bottom-then-top', [3, 2]]]) {
      const acc = await bank(c);
      await open(acc); await load(content); await mapSingle(); await analyse();
      const initial = await rows();
      for (const line of steps) { await tick(line); await category(line); }
      const ticked = await rows();
      const button = await importButton();
      await b.shot(`W1-${label}-preview.png`);
      const message = await doImport();
      await b.shot(`W1-${label}-result.png`);
      out[label] = { initial, bothChecked: ticked.every((r) => r.checked), button, sent: sentLines(confirms().at(-1)), reply: confirms().at(-1).reply, message, ledger: active(acc).filter((p) => p.record).length };
    }
    // With a rule, the first line comes pre-ticked: untick and tick it again.
    const rule = await c.post('/categorization/rules', { pattern: 'Padaria Regra', matchType: 'CONTAINS', categoryId: cats.expense });
    const ruled = csvOf('2026-10-02,Padaria Regra,-3.10', '2026-10-02,Padaria Regra,-3.10');
    for (const [label, retick] of [['rule-tick-second-only', false], ['rule-untick-retick-first', true]]) {
      const acc = await bank(c);
      await open(acc); await load(ruled); await mapSingle(); await analyse();
      const initial = await rows();
      await tick(3);
      if (retick) { await tick(2); await tick(2); }
      const button = await importButton();
      const message = await doImport();
      out[label] = { ruleStatus: rule.status, initialChecked: initial.map((r) => r.checked), button, sent: sentLines(confirms().at(-1)), reply: confirms().at(-1).reply, message, ledger: active(acc).filter((p) => p.record).length };
    }
    return out;
  });

  // W2 — one tick on a line shown as "Duplicado".
  await scenario('W2-implicit-separate-movement', async () => {
    const acc = await bank(c);
    const content = csvOf('2026-10-01,Renda,-700.00');
    const first = must(await upload(c, acc, content), 'first');
    must(await confirm(c, first.batchId, select(first.records, cats)), 'first confirm');
    await open(acc); await load(content); await mapSingle(); await analyse();
    const before = await rows();
    await tick(2); await category(2);
    const screen = await b.evaluate(`document.querySelector('main')?.innerText ?? document.body.innerText`);
    await b.shot('W2-duplicate-ticked.png');
    const message = await doImport();
    const request = confirms().at(-1);
    const batchId = request.url.split('/')[4];
    return {
      before, screenMentionsSeparateMovement: /outro movimento|movimento separado|é outro|declar/i.test(screen),
      dialogOpened: b.problems.some((p) => p.startsWith('diálogo nativo')),
      sent: request.body.selections.map((s) => ({ separateMovement: s.separateMovement ?? false })), reply: request.reply, message,
      ledger: active(acc).filter((p) => p.record).length,
      overrideAudit: db(`select count(*)::int n from audit_events where "entityId"='${batchId}' and action='import.duplicate_overridden'`)[0].n,
      screenText: screen.slice(0, 900),
    };
  });

  // W3 — what the screen says when lines are skipped without a reason (repeated bank id).
  await scenario('W3-result-message', async () => {
    const acc = await bank(c);
    const content = 'date,description,amount,ref\n2026-10-01,Padaria,-3.20,000123\n2026-10-09,Farmacia,-45.90,000123\n2026-10-12,Combustivel,-60.00,000123\n';
    await open(acc); await load(content); await mapSingle({ ref: 'ref' }); await analyse();
    const preview = await rows();
    for (const line of [2, 3, 4]) { await tick(line); await category(line); }
    const message = await doImport();
    const page = await b.evaluate('document.body.innerText');
    await b.shot('W3-result.png');
    return { preview, reply: confirms().at(-1).reply, message, pageNamesSkippedLines: /Farmacia|Combustivel|Linha 3|Linha 4/.test(page), ledger: active(acc).filter((p) => p.record).length };
  });

  // W4 — can an abandoned or finished batch be opened again?
  await scenario('W4-reopen-batches', async () => {
    const acc = await bank(c);
    await open(acc); await load(csvOf('2026-10-01,Pendente de rever,-9.00', 'xx,Linha com erro,-1.00')); await mapSingle(); await analyse();
    const batchId = creates().at(-1).reply.batchId;
    const previewHadError = (await b.text()).includes('Data inválida');
    await b.goto(`${WEB}/importar`);
    await b.has('Importações anteriores');
    const name = await accountName(acc);
    const row = await b.evaluate(`(() => { const tr = [...document.querySelectorAll('table tbody tr')].find((r) => r.innerText.includes(${JSON.stringify(name)})); return tr ? { text: tr.innerText.replace(/\\s+/g, ' '), links: tr.querySelectorAll('a').length, buttons: tr.querySelectorAll('button').length, focusable: tr.querySelectorAll('[tabindex],input,select').length } : null; })()`);
    const urlBefore = await b.evaluate('location.href');
    await b.evaluate(`[...document.querySelectorAll('table tbody tr')].find((r) => r.innerText.includes(${JSON.stringify(name)}))?.click()`);
    const afterClick = { url: await b.evaluate('location.href'), pendingLineVisible: (await b.text()).includes('Pendente de rever') };
    await b.shot('W4-history.png');
    return { previewHadError, row, urlBefore, afterClick, webCalledGetPreview: seen.some((s) => s.method === 'GET' && s.url.includes(`${batchId}/preview`)) };
  });

  // W5 — second file after "Recomeçar": what is shown against what is sent.
  await scenario('W5-second-file-after-restart', async () => {
    const acc = await bank(c);
    await open(acc);
    await load('date,description,amount,ref\n2026-10-01,Primeiro,-1.00,A1\n', 'primeiro.csv'); await mapSingle({ ref: 'ref' });
    await b.click('Recomeçar');
    await b.waitFor(`document.querySelector('#imp-file') && !document.querySelector('#imp-file').disabled`, 'upload step again');
    await load('date,description,amount,saldo\n2026-10-02,Segundo,-2.00,10\n', 'segundo.csv');
    await b.has('Indicar o que é cada coluna');
    const shown = await b.evaluate(`Object.fromEntries(['map-date','map-dateformat','map-desc','map-decimal','map-amount','map-extid','map-debit','map-credit'].map((id) => { const el = document.getElementById(id); return [id, el ? el.options[el.selectedIndex]?.text ?? '' : null]; }))`);
    const radios = await b.evaluate(`[...document.querySelectorAll('input[name=amountMode]')].map((r) => r.checked)`);
    await b.shot('W5-second-file-mapping.png');
    await analyse();
    const sent = creates().at(-1).body;
    return { shown, amountModeRadios_split_single: radios, sentFilename: sent.filename, sentMapping: sent.mapping, status: creates().at(-1).status, shownRows: await rows() };
  });

  // W6 — meal benefit import: second file on the same screen, order of ticking, ticking a duplicate.
  await scenario('W6-benefit-import', async () => {
    const meal = await mealCard(c);
    const mealName = must(await c.get('/benefit-cards'), 'cards').cards?.find((x) => x.id === meal)?.name
      ?? db(`select name from financial_accounts where id='${meal}'`)[0].name;
    const openMeal = async () => {
      await b.goto(`${WEB}/beneficios`);
      await b.click(mealName);
      await b.click('Importar extrato');
      await b.waitFor(`document.querySelector('#bi-file')`, 'benefit file input');
    };
    const biRows = () => b.evaluate(`[...document.querySelectorAll('table tbody tr')].filter((tr) => tr.querySelector('input[type=checkbox]') && /Cafe|Pao|Primeiro|Segundo/.test(tr.innerText)).map((tr) => ({ checked: tr.querySelector('input[type=checkbox]').checked, text: tr.innerText.replace(/\\s+/g, ' ').slice(0, 220) }))`);
    const shownSelects = () => b.evaluate(`[...document.querySelector('#bi-file').closest('form').querySelectorAll('select')].map((s) => [s.labels?.[0]?.textContent, s.options[s.selectedIndex]?.text])`);
    await openMeal();
    await pickFile('#bi-file', 'um.csv', Buffer.from('date,description,amount\n2026-10-01,Primeiro,-1.00\n'));
    await b.waitFor(`[...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.text === 'description'))`, 'columns of file 1');
    await b.select('Formato da data', 'ano-mês-dia'); await b.select('Separador decimal', 'ponto');
    const shownFirst = await shownSelects();
    await pickFile('#bi-file', 'dois.csv', Buffer.from('dia,texto,total\n2026-10-02,Segundo,-2.00\n'));
    await b.waitFor(`[...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.text === 'texto'))`, 'columns of file 2');
    const shownSecondUnknownNames = await shownSelects();
    await b.shot('W6-second-file.png');

    // order of ticking on this screen
    const tickRow = (index) => b.evaluate(`(() => { const trs = [...document.querySelectorAll('table tbody tr')].filter((tr) => /Cafe/.test(tr.innerText)); trs[${index}].querySelector('td input[type=checkbox]').click(); })()`);
    const chooseCategory = (line) => b.select(`Categoria da linha ${line}`, leafPath(cats.expense));
    const coffee = csvOf('2026-10-01,Cafe,-2.50', '2026-10-01,Cafe,-2.50');
    const analyseMeal = async (content) => {
      await openMeal();
      await pickFile('#bi-file', 'cafe.csv', Buffer.from(content));
      await b.waitFor(`[...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.text === 'description'))`, 'columns');
      await b.select('Formato da data', 'ano-mês-dia'); await b.select('Separador decimal', 'ponto');
      await b.click('Pré-visualizar');
      await b.has('Confirmar importação');
    };
    await analyseMeal(coffee);
    const initial = await biRows();
    // The categorisation rule of W1 does not match: nothing is pre-ticked. Tick bottom first.
    await tickRow(1); await tickRow(0);
    await chooseCategory(3); await chooseCategory(2);
    await b.click('Importar 2'); await b.has('movimento(s) importado(s)');
    const orderSent = sentLines(confirms().at(-1));
    const orderReply = confirms().at(-1).reply;
    const afterOrder = active(meal).filter((p) => p.record).length;

    // ticking only the main box of a line already imported, without declaring it another movement
    await analyseMeal(csvOf('2026-10-01,Cafe,-2.50'));
    const dupRows = await biRows();
    await tickRow(0); await chooseCategory(2);
    await b.click('Importar 1'); await b.has('movimento(s) importado(s)');
    const dupMessage = await b.evaluate(`document.querySelector('.alert')?.innerText ?? ''`);
    await b.shot('W6-duplicate-result.png');
    return { shownFirst, shownSecondUnknownNames, initial, orderSent, orderReply, afterOrder, dupRows, dupSent: sentLines(confirms().at(-1)), dupReply: confirms().at(-1).reply, dupMessage, finalLedger: active(meal).filter((p) => p.record).length };
  });

  // W7 — Windows-1252 and other encodings through the file picker.
  await scenario('W7-encodings', async () => {
    const out = {};
    const text = 'date,description,amount\r\n2026-10-01,Pão e café no Açougue João,-4.20\r\n2026-10-02,Óptica Conceição – nº 5 €,-9.90\r\n';
    const cp1252 = Buffer.from([...text].map((ch) => ({ '–': 0x96, '€': 0x80 })[ch] ?? ch.charCodeAt(0)));
    const variants = { windows1252: cp1252, utf8bom: Buffer.from(`\uFEFF${text}`, 'utf8'), utf16le: Buffer.from(`\uFEFF${text}`, 'utf16le') };
    for (const [name, bytes] of Object.entries(variants)) {
      const acc = await bank(c);
      await open(acc); await pickFile('#imp-file', `${name}.csv`, bytes);
      await b.waitFor(`document.body.innerText.includes('Indicar o que é cada coluna') || document.querySelector('[role=alert]')`, 'mapping or error');
      if (!(await b.text()).includes('Indicar o que é cada coluna')) {
        out[name] = { stoppedAtRead: await b.evaluate(`document.querySelector('[role=alert]').innerText`), requests: seen.length };
        continue;
      }
      const options = await b.optionsOf('Data');
      if (!options.includes('date')) {
        out[name] = { columnsShownToPerson: options.map((o) => o.replace(/\u0000/g, '\\0')) };
        await b.shot(`W7-${name}-mapping.png`);
        await b.check('Uma coluna com sinal');
        await b.select('Data', options[1]); await b.select('Descrição', options[2]); await b.select('Valor', options[3]);
        await b.click('Analisar ficheiro');
        await b.waitFor(`document.querySelector('.alert--error') || document.body.innerText.includes('Rever antes de gravar')`, 'server answer');
        out[name].serverAnswer = { status: creates().at(-1).status, shownError: await b.evaluate(`(document.querySelector('.alert--error')?.innerText ?? '').replace(/\\u0000/g, '\\\\0').slice(0, 300)`) };
        continue;
      }
      await mapSingle(); await analyse();
      const preview = await rows();
      for (const line of [2, 3]) { await tick(line); await category(line); }
      await doImport();
      out[name] = { previewDescriptions: preview.map((r) => r.cells[2]), savedDescriptions: active(acc).filter((p) => p.record).map((p) => p.description), exact: JSON.stringify(active(acc).filter((p) => p.record).map((p) => p.description)) === JSON.stringify(['Pão e café no Açougue João', 'Óptica Conceição – nº 5 €']) };
    }
    return out;
  });

  // W8 — TRC-001 through the screen: the same card file again, payment chosen again.
  await scenario('W8-card-payment-again', async () => {
    const card = await creditCard(c);
    const from = await bank(c, 'EUR', '5000.00');
    must(await c.post('/transactions/expense', { cardId: card.id, categoryId: cats.expense, amount: '300.00', currency: 'EUR', date: '2026-09-10', description: 'Compra' }), 'buy');
    const content = csvOf('2026-10-05,PAGAMENTO RECEBIDO,100.00');
    const out = {};
    for (const round of ['first', 'again']) {
      await open(card.accountId); await load(content); await mapSingle(); await analyse();
      const preview = await rows();
      await b.select('O que é a linha 2', 'Pagamento da fatura');
      await b.select('Conta de origem da linha 2', await accountName(from));
      await b.select('Fatura paga pela linha 2', 'Fecho');
      const screen = await b.evaluate('document.body.innerText');
      await b.shot(`W8-${round}-preview.png`);
      const message = await doImport();
      out[round] = { preview, screenAsksToDeclareAnotherMovement: await Promise.resolve(/Confirmo que não é um movimento já registado/.test(screen)), declaredBoxTicked: false, sent: confirms().at(-1).body.selections.map((s) => ({ cardLine: s.cardLine, separateMovement: s.separateMovement ?? false })), reply: confirms().at(-1).reply, message };
    }
    out.bankPayments = active(from).filter((p) => p.kind === 'CARD_PAYMENT').map((p) => [p.date, p.amount]);
    return out;
  });

  // W9 — what the counters on screen say for a file whose lines were merged (TRC-002), and the comma-heavy file (TRC-018).
  await scenario('W9-lines-read-and-delimiter', async () => {
    const out = {};
    const merged = csvOf('2026-10-02,Loja A,-1.10', '2026-10-03,Monitor 27",-199.00', '2026-10-04,Loja B,-4.10', '2026-10-05,Loja C,-5.10', '2026-10-07,Cabo 2",-9.00', '2026-10-08,Loja D,-7.10');
    await open(await bank(c)); await load(merged); await mapSingle(); await analyse();
    out.strayQuote = { dataLinesInFile: 6, stats: await b.evaluate(`[...document.querySelectorAll('.grid--stats > div')].map((d) => d.innerText.replace(/\\s+/g, ' '))`), rows: await rows(), warning: await b.evaluate(`document.querySelector('.alert--warning')?.innerText ?? null`) };
    await b.shot('W9-stray-quote.png');
    const heavy = ['date;description;amount', ...[1, 2, 3, 4].map((i) => `2026-10-0${i};Rua A, 12, Lisboa, loja ${i};-1,50`)].join('\n');
    await open(await bank(c)); await load(heavy);
    await b.has('Indicar o que é cada coluna');
    const columns = await b.optionsOf('Data');
    await b.check('Uma coluna com sinal'); await b.select('Valor', 'amount');
    await b.click('Analisar ficheiro');
    await b.waitFor(`document.querySelector('.alert--error')`, 'error alert');
    out.commaHeavy = { columnsShown: columns, error: await b.evaluate(`document.querySelector('.alert--error').innerText`) };
    await b.shot('W9-delimiter.png');
    return out;
  });
} finally {
  if (b) await b.close();
  server.close();
  server.closeAllConnections?.();
}
writeFileSync(join(EV, only ? `s9-web-rerun-${only.join('-')}.json` : 's9-web.json'), JSON.stringify(results, null, 1));
process.exit(0);
