// Real UI driver (headless Chrome via the repo's CDP helper). Throwaway profile.
import { openBrowser } from '<repo>/scripts/e2e/browser.mjs';
import { sql, PASSWORD } from './lib.mjs';
export const WEB = 'http://127.0.0.1:5189';
export const SHOTS = new URL('../evidence/ui/', import.meta.url).pathname;
let n = 0;
export async function ui(web = WEB) {
  const b = await openBrowser({ artifacts: SHOTS, width: 1400, height: 1000 });
  /** fetch inside the page, so setup shares the UI session. */
  const api = async (method, path, body) => {
    const r = await b.evaluate(`(async () => { const r = await fetch('/api/v1' + ${JSON.stringify(path)}, { method: ${JSON.stringify(method)}, headers: ${body ? "{ 'Content-Type': 'application/json' }" : '{}'}, ${body ? `body: JSON.stringify(${JSON.stringify(body)}),` : ''} }); const t = await r.text(); return { status: r.status, text: t }; })()`);
    if (r.status >= 400) throw new Error(`${method} ${path} ${r.status} ${r.text}`);
    return r.text ? JSON.parse(r.text) : null;
  };
  /** New household for each scenario. */
  const fresh = async (tag) => {
    await b.goto(web);
    await b.evaluate(`fetch('/api/v1/auth/logout', {method:'POST'}).then(()=>1).catch(()=>1)`);
    const email = `ui-${tag}-${Date.now()}-${++n}@exemplo.local`;
    await api('POST', '/auth/register', { email, password: PASSWORD, displayName: `UI ${tag}`, baseCurrency: 'EUR' });
    const w = { email };
    w.bank = (await api('POST', '/accounts', { name: 'Banco Ficticio', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
    let cats = await api('GET', '/categories/flat');
    if (!cats.some((x) => x.type === 'EXPENSE' && x.parentId)) {
      for (const [type, name] of [['EXPENSE', 'Despesas QA'], ['INCOME', 'Receitas QA']]) {
        const root = await api('POST', '/categories', { name, type });
        await api('POST', '/categories', { name: `${name} filha`, type, parentId: root.id });
      }
      cats = await api('GET', '/categories/flat');
    }
    const e = cats.find((x) => x.type === 'EXPENSE' && x.parentId); const i = cats.find((x) => x.type === 'INCOME' && x.parentId);
    Object.assign(w, { exp: e.id, expPath: e.path, inc: i.id, incPath: i.path });
    return w;
  };
  const q = JSON.stringify;
  const openImport = async () => { await b.goto(`${web}/importar`); await b.has('Escolher conta e ficheiro'); };
  /** Client-side navigation (keeps the SPA, and so the page state, as a user would). */
  const nav = async (label) => { await b.evaluate(`[...document.querySelectorAll('a')].find(a => a.textContent.trim() === ${q(label)}).click()`); await b.sleep(500); };
  const waitSel = (sel) => b.waitFor(`document.querySelector(${q(sel)})`, sel);
  const setSelect = async (sel, optionText) => {
    await b.waitFor(`[...(document.querySelector(${q(sel)})?.options ?? [])].some(o => o.text.includes(${q(optionText)}))`, `${sel} -> ${optionText}`);
    await b.evaluate(`(() => { const s = document.querySelector(${q(sel)}); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s, [...s.options].find(o => o.text.includes(${q(optionText)})).value); s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await b.sleep(250);
  };
  /** Same event a real file chooser produces: assigns File objects to the input. */
  const upload = async (content, filename = 'qa.csv', bytes) => {
    await b.waitFor(`document.querySelector('#imp-file') && !document.querySelector('#imp-file').disabled`);
    const data = bytes ? `new Uint8Array(${q([...bytes])})` : q(content);
    await b.evaluate(`(() => { const i = document.querySelector('#imp-file'); const dt = new DataTransfer(); dt.items.add(new File([${data}], ${q(filename)}, {type:'text/csv'})); i.files = dt.files; i.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await b.sleep(500);
  };
  const mappingState = () => b.evaluate(`(() => { const v = (id) => { const s = document.querySelector(id); return s ? (s.options[s.selectedIndex]?.text ?? '') : null; }; return { date: v('#map-date'), dateFormat: v('#map-dateformat'), description: v('#map-desc'), decimal: v('#map-decimal'), amountMode: [...document.querySelectorAll('input[name=amountMode]')].map(r => r.checked).join(','), amount: v('#map-amount'), debit: v('#map-debit'), credit: v('#map-credit'), externalId: v('#map-extid') }; })()`);
  const singleAmount = async () => { await b.evaluate(`document.querySelectorAll('input[name=amountMode]')[1].click()`); await b.sleep(200); };
  const clickText = async (prefix) => {
    await b.waitFor(`[...document.querySelectorAll('button')].some(x => x.textContent.trim().startsWith(${q(prefix)}) && !x.disabled)`, `botão ativo ${prefix}`);
    await b.evaluate(`[...document.querySelectorAll('button')].find(x => x.textContent.trim().startsWith(${q(prefix)})).click()`);
    await b.sleep(400);
  };
  const analyse = async () => { await clickText('Analisar ficheiro'); await b.has('Rever antes de gravar'); await b.sleep(900); };
  const rows = () => b.evaluate(`[...document.querySelectorAll('tbody tr')].map(tr => { const td = tr.querySelectorAll('td'); const cb = tr.querySelector('input[type=checkbox][aria-label^="Importar linha"]'); return { import: cb ? (cb.checked ? '[x]' : '[ ]') : td[0].innerText.trim(), line: td[1]?.innerText, date: td[2]?.innerText, desc: td[3]?.innerText.replace(/\\n/g,' / '), amount: td[4]?.innerText, state: td[5]?.innerText, selects: [...tr.querySelectorAll('select')].map(s => s.getAttribute('aria-label') + ' = ' + (s.options[s.selectedIndex]?.text ?? '')) }; })`);
  const footer = () => b.evaluate(`(() => { const btn = [...document.querySelectorAll('button')].find(x => /^Importar \\d+ lan/.test(x.textContent.trim())); return btn ? { text: btn.parentElement.innerText.replace(/\\n/g,' | '), disabled: btn.disabled } : null; })()`);
  const tick = async (line) => { await b.evaluate(`document.querySelector('input[aria-label="Importar linha ${line}"]').click()`); await b.sleep(250); };
  const pick = (aria, text) => setSelect(`select[aria-label="${aria}"]`, text);
  const checkbox = async (aria) => { await waitSel(`input[aria-label="${aria}"]`); await b.evaluate(`document.querySelector('input[aria-label="${aria}"]').click()`); await b.sleep(250); };
  const confirm = async () => {
    await clickText('Importar ');
    await b.waitFor(`document.body.innerText.includes('Importadas:') || document.querySelector('.alert--error')`, 'resultado');
    await b.sleep(500);
    return b.evaluate(`[...document.querySelectorAll('.alert, [role=alert], [role=status]')].map(e => e.innerText).join(' || ')`);
  };
  return { b, api, fresh, openImport, nav, setSelect, upload, mappingState, singleAmount, clickText, analyse, rows, footer, tick, pick, checkbox, confirm, waitSel };
}
