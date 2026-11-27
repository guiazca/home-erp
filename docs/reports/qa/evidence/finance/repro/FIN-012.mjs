// FIN-012: the web formats money through Number(); above about 9e13 the cents change.
// Pure reproduction of apps/web/src/lib/format.ts formatMoney (same Intl call). usage: node FIN-012.mjs [apiBase ignored]
import { check, finish } from './_lib.mjs';
const formatLikeWeb = (amount) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }).format(Number(amount));
check('90071992547409.93 is displayed with the same cents', '90071992547409.93', formatLikeWeb('90071992547409.93'));
check('99999999999999.99 is displayed unchanged', '99999999999999.99', formatLikeWeb('99999999999999.99'));
finish();
