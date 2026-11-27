// IMP-021: the benefit card import reads every file as UTF-8 (the main import falls back to Windows-1252):
// accents become U+FFFD in the stored description. Needs Chrome and the prebuilt web; serves it on 127.0.0.1:3353.
// usage: node IMP-021.mjs <apiBase on 127.0.0.1>   (fresh empty database)
import { spawn } from 'node:child_process';
import { openBrowser } from '<repo>/scripts/e2e/browser.mjs';
import { report } from './_lib.mjs';
const apiPort = new URL(process.argv[2]).port;
const web = spawn(process.execPath, [new URL('../harness/web-server.mjs', import.meta.url).pathname], { env: { ...process.env, API_PORT: apiPort, WEB_PORT: '3353' }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const b = await openBrowser({ width: 1400, height: 1000 });
let text = '';
try {
  await b.goto('http://127.0.0.1:3353');
  const call = (path, body) => b.evaluate(`fetch('/api/v1${path}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.status)`);
  await call('/auth/register', { email: `imp021-${Date.now()}@example.test`, password: 'synthetic-password-123', displayName: 'QA Synthetic' });
  await call('/benefit-cards', { name: 'UI beneficio', currency: 'EUR', openingBalance: '100.00' });
  await b.goto('http://127.0.0.1:3353/beneficios');
  await b.has('UI beneficio');
  await b.sleep(800);
  const press = (label) => b.evaluate(`[...document.querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)})?.click()`);
  // open the card detail first when it is not already open (same steps as harness/ui5.mjs)
  await b.evaluate(`(() => { const all = [...document.querySelectorAll('button')]; if (!all.some((x) => x.innerText.trim() === 'Importar extrato')) all.find((x) => x.innerText.includes('UI beneficio') || /Ver|Detalhe|Abrir/.test(x.innerText))?.click(); return true; })()`);
  await b.sleep(900);
  await press('Importar extrato');
  await b.waitFor(`document.querySelector('#bi-file')`, 'file input');
  const bytes = [...Buffer.from('Data;Descrição;Montante\n06-10-2026;PADARIA SÃO JOÃO;-4,00\n', 'latin1')];
  await b.evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File([new Uint8Array(${JSON.stringify(bytes)})], 'latin1.csv')); const el = document.querySelector('#bi-file'); el.files = dt.files; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await b.sleep(1000);
  await press('Pré-visualizar');
  await b.has('Confirmar importação');
  text = await b.text();
} finally {
  await b.close();
  web.kill();
}
report('IMP-021', text.includes('�'), { descriptionShown: text.match(/PADARIA[^\n]*/)?.[0] });
