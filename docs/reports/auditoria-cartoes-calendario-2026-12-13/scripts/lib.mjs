// Oráculo independente (escrito de raiz a partir das regras documentadas, sem importar código do ERP).
import { createClient, uniqueEmail, PASSWORD } from '../../../../scripts/lib/client.mjs';
export const BASE = 'http://127.0.0.1:3341';
export const results = [];
export function check(area, label, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  results.push({ area, label, ok, expected, actual });
  console.log(`${ok ? ' ok ' : 'FAIL'} [${area}] ${label}${ok ? '' : `\n        esperado: ${JSON.stringify(expected)}\n        obtido:   ${JSON.stringify(actual)}`}`);
}
export const cents = (s) => (s === null || s === undefined ? null : Math.round(Number(s) * 100));
export const fmt = (c) => (c / 100).toFixed(2);
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const clamp = (y, m, d) => Math.min(d, dim(y, m));
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const addM = (y, m, k) => { const t = y * 12 + (m - 1) + k; return [Math.floor(t / 12), (t % 12) + 1]; };
export function closingOf(date, cd) {
  const [y, m, d] = date.split('-').map(Number);
  let [cy, cm] = d <= clamp(y, m, cd) ? [y, m] : addM(y, m, 1);
  return ymd(cy, cm, clamp(cy, cm, cd));
}
export function dueOf(closing, cd, dd) {
  const [y, m] = closing.split('-').map(Number);
  const [dy, dm] = dd > cd ? [y, m] : addM(y, m, 1);
  return ymd(dy, dm, clamp(dy, dm, dd));
}
// Ciclos de um cartão: charges = [{date, cents}] (negativos = devoluções).
export function oracleStatements(charges, cd, dd) {
  const map = new Map();
  for (const ch of charges) {
    const c = closingOf(ch.date, cd);
    const cur = map.get(c) ?? { closing: c, due: dueOf(c, cd, dd), total: 0 };
    cur.total += ch.cents;
    map.set(c, cur);
  }
  return [...map.values()].sort((a, b) => a.closing.localeCompare(b.closing));
}
// Regra de crédito (documentada): o excedente de um ciclo transita para o seguinte e nunca liquida um anterior.
export function oracleCarry(stmts) {
  let carry = 0;
  return stmts.map((s) => {
    const bf = carry;
    const left = s.total - s.paid;
    const due = Math.max(left, 0);
    const surplus = Math.max(-left, 0);
    const applied = Math.min(bf, due);
    carry = bf - applied + surplus;
    return { ...s, creditBroughtForward: bf, creditApplied: applied, outstanding: due - applied, creditCarriedForward: carry };
  });
}
export async function household(label) {
  const c = createClient(BASE);
  const r = await c.post('/auth/register', { email: uniqueEmail(label), password: PASSWORD, displayName: label });
  if (r.status >= 300) throw new Error('registo: ' + r.text);
  const cats = (await c.get('/categories/flat')).json;
  const expense = cats.find((x) => x.type === 'EXPENSE' && x.parentId).id;
  const income = cats.find((x) => x.type === 'INCOME' && x.parentId).id;
  const me = (await c.get('/auth/members')).json[0].personId;
  return { c, expense, income, me };
}
export const accBal = async (h, id) => cents((await h.c.get('/accounts')).json.find((a) => a.id === id).balance);
export const money = (s) => s; 
