// Shared by repro/UI-*.mjs. Usage of every repro:
//   node repro/UI-XXX.mjs <apiBase> [webBase]
// Preconditions: API on <apiBase> over a FRESH EMPTY database; the web dev server (or built dist with /api
// proxy) on webBase (default http://127.0.0.1:5185) proxying to that same API; Google Chrome installed.
// Exit code 1 = defect present, 0 = absent, 2 = could not run.
import { openBrowser, closeAll } from '../lib/drv.mjs';
import { createClient } from '../lib/client.mjs';
export const API = (process.argv[2] ?? 'http://127.0.0.1:3345').replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
export const WEB = process.argv[3] ?? 'http://127.0.0.1:5185';
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(API) || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(WEB)) { console.error('Recusado: apenas alvos locais.'); process.exit(2); }
export const PW = 'palavra-passe-sintetica-123';
export const q = JSON.stringify;
export async function setup({ email = 'repro-admin@exemplo.local' } = {}) {
  const c = createClient(API);
  const must = async (m, p, body) => { const r = await c.raw(m, p, body); if (r.status >= 300) throw new Error(`${m} ${p} ${r.status} ${r.text}`); return r.json; };
  await must('POST', '/auth/register', { email, password: PW, displayName: 'Pessoa Sintética', householdName: 'Casa Repro' });
  const cats = await must('GET', '/categories/flat');
  const expense = cats.filter((x) => x.type === 'EXPENSE' && x.parentId); const income = cats.filter((x) => x.type === 'INCOME' && x.parentId);
  const account = await must('POST', '/accounts', { name: 'Conta Repro', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: '2026-01-01' });
  return { c, must, expense, income, account, email };
}
export async function browser(email = 'repro-admin@exemplo.local', opts = { width: 1280, height: 900 }) {
  const b = await openBrowser(opts);
  await b.goto(WEB + '/'); await b.waitFor(`document.querySelector('#email')`);
  await b.fill('Email', email); await b.fill('Palavra-passe', PW); await b.submit('Email');
  await b.waitFor(`document.querySelector('.sidebar')`); await b.sleep(800);
  return b;
}
export async function idle(b) { for (let i = 0; i < 60; i++) { await b.sleep(300); if (!b.net.some((n) => n.status === null) && !(await b.evaluate(`/A carregar|A comparar/.test(document.body.innerText)`))) return; } }
export async function open(b, path) { await b.goto(WEB + path); await b.waitFor(`document.querySelector('main')`, 'aplicação desenhada em ' + path); await idle(b); }
export const button = (text, root = 'document.querySelector("main")') => `[...${root}.querySelectorAll('button,a')].find((el) => nameOf(el).startsWith(${q(text)}))`;
export async function press(b, text, root) { await b.waitFor(`(() => { ${b.HELPERS} return ${button(text, root)} })()`, 'botão ' + text); await b.mouseClick(button(text, root)); await b.sleep(350); await idle(b); }
export const setField = async (b, label, v) => { await b.waitFor(`(() => { ${b.HELPERS} return field(${q(label)}) })()`, 'campo ' + label); await b.run(`setValue(field(${q(label)}), ${q(v)})`); };
export const pickFirst = (b, label) => b.run(`const s = field(${q(label)}); setValue(s, [...s.options].find((o) => o.value && !o.value.startsWith('card:')).value)`);
export async function finish(b, defect, detail) {
  console.log(JSON.stringify({ defectPresent: defect, ...detail }, null, 1));
  if (b) await b.close();
  process.exitCode = defect ? 1 : 0;
}
export const inconclusive = (reason) => { throw new Error('INCONCLUSIVO: ' + reason); };
export async function run(main) {
  try { await main(); }
  catch (e) { console.error('NÃO EXECUTADO:', e.message); process.exitCode = 2; }
  finally { await closeAll(); }
}
