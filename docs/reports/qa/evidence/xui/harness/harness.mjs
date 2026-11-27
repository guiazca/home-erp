// QA-001 xui harness. UI actions: element.focus()/element.click() from script, text typed with
// execCommand('insertText') (the browser editing pipeline: maxlength, input events), Enter via CDP.
// <select>, date inputs and file inputs are set from script. Setup data goes through the API.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../../../lib/browser-offline.mjs';
import { createClient, PASSWORD } from '<repo>/scripts/lib/client.mjs';
import { startProxy } from './proxy.mjs';

export const EVIDENCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'evidence');
export const EMAIL = 'qa.xui@exemplo.local';
export { PASSWORD };
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Lisbon' }).format(new Date());
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Registers the first user (fresh database assumed) and returns API helpers. */
export async function setup(apiArg) {
  const origin = apiArg.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
  const client = createClient(origin);
  const ok = (r, what) => { if (r.status >= 300) throw new Error(`setup ${what}: ${r.status} ${r.text.slice(0, 300)}`); return r.json; };
  ok(await client.post('/auth/register', { email: EMAIL, password: PASSWORD, displayName: 'Ana Sintética', householdName: 'Casa QA' }), 'register');
  const get = async (p) => ok(await client.get(p), p);
  const post = async (p, b) => ok(await client.post(p, b), p);
  const cats = await get('/categories/flat');
  const leaf = (type, i = 0) => cats.filter((c) => c.type === type && c.parentId)[i];
  const account = (name, extra = {}) => post('/accounts', { name, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00', openingBalanceDate: addDays(today(), -200), ...extra });
  return { origin, client, get, post, cats, leaf, account };
}

const PAGE = `
  const norm = (s) => (s ?? '').replace(/\\s+/g, ' ').trim();
  const nameOf = (el) => norm(el.getAttribute('aria-label') || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || el.textContent);
  const all = (sel, scope) => [...((scope ? document.querySelector(scope) : document)?.querySelectorAll(sel) ?? [])];
  const pick = (list, text) => list.find((e) => nameOf(e) === text) ?? list.find((e) => nameOf(e).startsWith(text));
  const field = (label, scope) => pick(all('input,select,textarea', scope), label);
  const button = (text, scope) => pick(all('button,a', scope), text);
  const setValue = (el, value) => { const p = el.tagName === 'SELECT' ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(p.prototype, 'value').set.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); };`;

export async function openApp(apiArg, { width = 1200, height = 850, shots = 'shots' } = {}) {
  const proxy = await startProxy(apiArg);
  let br;
  try { br = await openBrowser({ width, height, artifacts: join(EVIDENCE, shots) }); } catch (e) { await proxy.close(); throw e; }
  const q = JSON.stringify;
  const run = (js) => br.evaluate(`(() => { ${PAGE} ${js} })()`);
  const until = (js, label) => br.waitFor(`(() => { ${PAGE} ${js} })()`, label);
  const ui = {
    br, proxy, run, until,
    sleep: br.sleep,
    async go(path) { await br.goto(`${proxy.url}${path}`); await br.sleep(500); },
    /** SPA navigation through the menu link, as a person does (no reload). */
    async nav(label, wait = 900) { await until(`return !!button(${q(label)}, '#main-nav')`, `menu ${label}`); await run(`const a = all('#main-nav a').find((e) => norm(e.textContent).startsWith(${q(label)})); a.focus(); a.click()`); await br.sleep(wait); },
    async type(label, text, scope) {
      await until(`return !!field(${q(label)}, ${q(scope ?? null)})`, `field ${label}`);
      await run(`const el = field(${q(label)}, ${q(scope ?? null)}); el.focus(); el.select?.(); if (${q(text)} === '') document.execCommand('delete'); else document.execCommand('insertText', false, ${q(text)});`);
      await br.sleep(60);
    },
    async set(label, value, scope) { await until(`return !!field(${q(label)}, ${q(scope ?? null)})`, `field ${label}`); await run(`setValue(field(${q(label)}, ${q(scope ?? null)}), ${q(value)})`); await br.sleep(60); },
    async choose(label, optionText, scope) {
      await until(`return [...(field(${q(label)}, ${q(scope ?? null)})?.options ?? [])].some((o) => o.text.includes(${q(optionText)}))`, `option ${optionText} in ${label}`);
      await run(`const s = field(${q(label)}, ${q(scope ?? null)}); setValue(s, [...s.options].find((o) => o.text.includes(${q(optionText)})).value)`);
      await br.sleep(120);
    },
    async click(text, { scope, wait = 700 } = {}) {
      await until(`const b = button(${q(text)}, ${q(scope ?? null)}); return !!b && !b.disabled`, `button ${text}`);
      await run(`const b = button(${q(text)}, ${q(scope ?? null)}); b.focus(); b.click()`);
      await br.sleep(wait);
    },
    buttonState: (text, scope) => run(`const b = button(${q(text)}, ${q(scope ?? null)}); return b ? { name: nameOf(b), disabled: !!b.disabled } : null`),
    fieldState: (label) => run(`const e = field(${q(label)}); return e ? { value: e.value, pattern: e.getAttribute('pattern'), valid: e.validity.valid, message: e.validationMessage, inForm: !!e.closest('form') } : null`),
    /** Everything the page says as a message (alerts and status regions). */
    messages: () => run(`return all('[role=alert],[role=status],.alert').map((e) => norm(e.textContent)).filter(Boolean)`),
    text: () => run(`return norm(document.querySelector('main')?.innerText ?? document.body.innerText)`),
    path: () => br.evaluate('location.pathname'),
    async login() {
      await ui.go('/');
      await ui.type('Email', EMAIL);
      await ui.type('Palavra-passe', PASSWORD);
      await ui.click('Entrar', { scope: 'form', wait: 1500 });
      await until(`return !!document.querySelector('#main-nav')`, 'app after login');
    },
    shot: (name) => br.shot(name),
    async close() { try { await br.close(); } finally { await proxy.close(); } },
  };
  return ui;
}

export function evidence(name, data) {
  mkdirSync(EVIDENCE, { recursive: true });
  writeFileSync(join(EVIDENCE, name), typeof data === 'string' ? data : JSON.stringify(data, null, 2));
}

/** Runs a scenario with a hard overall timeout; exit 1 = defect present, 0 = absent, 2 = harness error. */
export async function main(fn, { timeoutMs = 150_000, ...opts } = {}) {
  const api = process.argv[2];
  if (!api) { console.error('usage: node <script> <api base url>'); process.exit(2); }
  let ui;
  const hard = setTimeout(async () => { console.error('HARD TIMEOUT'); try { await ui?.close(); } finally { process.exit(2); } }, timeoutMs);
  let code = 2;
  try {
    const s = await setup(api);
    ui = await openApp(api, opts);
    const defect = await fn(s, ui);
    code = defect ? 1 : 0;
    console.log(defect ? 'DEFECT PRESENT' : 'DEFECT ABSENT');
  } catch (error) {
    console.error('HARNESS ERROR', error.stack ?? error);
  } finally {
    try { await ui?.close(); } catch { /* already closed */ }
    clearTimeout(hard);
  }
  process.exit(code);
}
