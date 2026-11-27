// Headless Chrome proof of the web defaults for the import findings. Synthetic data only.
// Needs: API on 3343 (fresh database) and harness/web-server.mjs on 3353.
import { openBrowser } from '<repo>/scripts/e2e/browser.mjs';

const WEB = 'http://127.0.0.1:3353';
const b = await openBrowser({ width: 1400, height: 1000, artifacts: new URL('../evidence/ui', import.meta.url).pathname });
const call = (method, path, body) => b.evaluate(`fetch('/api/v1${path}', { method: ${JSON.stringify(method)}, headers: ${body ? "{'Content-Type':'application/json'}" : '{}'}, body: ${body ? JSON.stringify(JSON.stringify(body)) : 'undefined'} }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))`);
const rows = () => b.evaluate(`[...document.querySelectorAll('tbody tr')].map((tr) => ({ ticked: tr.querySelector('input[type=checkbox]')?.checked ?? null, text: tr.innerText.replace(/\\s+/g, ' ').trim() }))`);
const body = () => b.evaluate('document.body.innerText');
const upload = (text, name, encoding = 'utf8', selector = '#imp-file') => {
  const bytes = [...Buffer.from(text, encoding)];
  return b.evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})], ${JSON.stringify(name)}, { type: 'text/csv' }));
    const el = document.querySelector(${JSON.stringify(selector)}); el.files = dt.files; el.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
};

try {
  await b.goto(WEB);
  const reg = await call('POST', '/auth/register', { email: `ui-${Date.now()}@example.test`, password: 'synthetic-password-123', displayName: 'QA Synthetic' });
  console.log('register', reg.status);
  const cats = (await call('GET', '/categories/flat')).json;
  const expense = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
  await call('POST', '/categorization/rules', { pattern: 'EXEMPLO', categoryId: expense });
  const account = async (name) => (await call('POST', '/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' })).json.id;
  const MAP = { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' };
  const seed = async (accountId, content) => {
    const p = (await call('POST', '/imports', { accountId, filename: 'seed.csv', content, mapping: MAP })).json;
    await call('POST', `/imports/${p.batchId}/confirm`, { selections: p.records.map((r) => ({ recordId: r.id, categoryId: expense })) });
  };
  const A = '2026-10-06;MERCADO EXEMPLO;-15.00';
  const dupAcc = await account('UI duplicados');
  await seed(dupAcc, `date;description;amount\n${A}`);
  const manualAcc = await account('UI manual');
  await call('POST', '/transactions/expense', { accountId: manualAcc, categoryId: expense, amount: '40.00', currency: 'EUR', date: '2026-10-06', description: 'loja (manual)' });
  const quoteAcc = await account('UI aspas');
  const decAcc = await account('UI decimal');

  const open = async (accountId, content, name, { format = 'ISO', decimal } = {}) => {
    await b.goto(`${WEB}/importar`);
    await b.waitFor(`[...(document.querySelector('#imp-account')?.options ?? [])].some((o) => o.value === ${JSON.stringify(accountId)})`, 'accounts');
    await b.select('Conta', await b.evaluate(`[...document.querySelector('#imp-account').options].find((o) => o.value === ${JSON.stringify(accountId)}).text`));
    await upload(content, name);
    await b.has('Indicar o que é cada coluna');
    await b.check('Uma coluna com sinal');
    const defaults = await b.evaluate(`({ dateFormat: document.querySelector('#map-dateformat').value, decimal: document.querySelector('#map-decimal').value })`);
    await b.evaluate(`(() => { const set = (id, v) => { const el = document.querySelector(id); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('change', { bubbles: true })); };
      set('#map-date', 'date'); set('#map-desc', 'description'); set('#map-amount', 'amount'); set('#map-dateformat', ${JSON.stringify(format)}); ${decimal ? `set('#map-decimal', ${JSON.stringify(decimal)});` : ''} return true; })()`);
    await b.click('Analisar ficheiro');
    await b.has('Rever antes de gravar');
    return defaults;
  };
  const confirmText = () => b.evaluate(`[...document.querySelectorAll('button')].map((x) => x.innerText + (x.disabled ? ' [disabled]' : '')).find((t) => t.startsWith('Importar'))`);

  console.log('\n== UI-1 account already holds one purchase; new export has two (one is new)');
  await open(dupAcc, `date;description;amount\n${A}\n${A}`, 'dia2.csv', { decimal: '.' });
  console.log(await rows(), await confirmText());
  await b.shot('ui1-second-identical-both-duplicate.png');

  console.log('\n== UI-2 manual movement, then statement: any control to link?');
  await open(manualAcc, 'date;description;amount\n2026-10-06;LOJA EXEMPLO;-40.00', 'manual.csv', { decimal: '.' });
  console.log(await rows(), await confirmText(), 'mentions "Ligar":', (await body()).includes('Ligar'));
  await b.shot('ui2-manual-no-link-control.png');

  console.log('\n== UI-3 inch marks swallow rows');
  await open(quoteAcc, 'date;amount;description\n2026-10-01;-10.00;TV 55" EXEMPLO\n2026-10-02;-20.00;BB EXEMPLO\n2026-10-03;-30.00;MONITOR 27" EXEMPLO\n2026-10-04;-40.00;DD EXEMPLO', 'aspas.csv', { decimal: '.' });
  console.log(await rows(), await confirmText(), (await body()).match(/Linhas lidas\s+\d+[\s\S]*?Com erro\s+\d+/i)?.[0].replace(/\s+/g, ' '));
  await b.shot('ui3-quotes-rows-merged.png');

  console.log('\n== UI-4 dot-decimal file with the untouched decimal default');
  const defaults = await open(decAcc, 'date;description;amount\n2026-10-01;CAFE EXEMPLO;-12.50', 'ponto.csv');
  console.log('mapping defaults', defaults, await rows(), await confirmText());
  await b.shot('ui4-decimal-default-x100.png');

  console.log('\n== UI-5 benefit card import of a Windows-1252 file');
  const ben = (await call('POST', '/benefit-cards', { name: 'UI beneficio', currency: 'EUR', openingBalance: '100.00' })).json;
  await b.goto(`${WEB}/beneficios`);
  await b.has('UI beneficio');
  await b.click('Importar');
  await b.waitFor(`document.querySelector('#bi-file')`, 'benefit file input');
  await upload('Data;Descrição;Montante\n06-10-2026;PADARIA SÃO JOÃO EXEMPLO;-4,00\n', 'latin1.csv', 'latin1', '#bi-file');
  await b.sleep(800);
  await b.click('Pré-visualizar').catch((e) => console.log(e.message.slice(0, 600)));
  await b.sleep(1200);
  console.log((await body()).split('Confirmar importação')[1]?.slice(0, 400) ?? (await body()).slice(-700));
  await b.shot('ui5-benefit-latin1.png');
  console.log('\nbrowser problems:', b.problems.slice(0, 8));
} finally {
  await b.close();
}
