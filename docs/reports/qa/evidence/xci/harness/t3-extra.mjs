// T3 (XCI-003): a lone CR is deleted by the parser: two lines are glued, an amount changes and a movement is lost.
// usage: node T3.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, brief, out, MAP, finish } from './h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 't3');
let n = 0;
async function show(label, content, mapping = MAP, currency = 'EUR') {
  const acc = await bankAccount(c, `Conta ${++n}`, currency);
  const r = await c.post('/imports', { accountId: acc, filename: 'qa.csv', content, mapping });
  console.log(`\n--- ${label}\nfile: ${JSON.stringify(content)}`);
  if (r.status >= 300) { out('refused', [r.status, r.json?.detail]); return { acc, p: null }; }
  out('preview', brief(r.json.records)); out('warnings', r.json.warnings);
  return { acc, p: r.json };
}
const H = 'date;description;amount';
const L = ['10/10/2026;CAFE;-10,00', '11/10/2026;PAO;-5,00', '12/10/2026;AGUA;-2,00'];
const v9 = await show('V9 whole-unit amounts (no decimals in the file)', 'date;description;amount\n10/10/2026;CAFE;-10\r11/10/2026;PAO;-5\n');
const v10 = await show('V10 one decimal', 'date;description;amount\n10/10/2026;CAFE;-10,5\r11/10/2026;PAO;-5,0\n');
const v11 = await show('V11 lone CR inside a description (embedded CR)', 'date;description;amount\n10/10/2026;PAG\rSERVICOS;-10,00\n');
finish(false, 'extra variants, observation only');
