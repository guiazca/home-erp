// IMP-009 race window measurement.
import { cardWorld, CARD_FILE, balance } from './cardlib.mjs';
import { log } from './lib.mjs';
const BANK = 'Date;Description;Amount\n2026-10-28;DEBITO CARTAO QA;-100.00\n';
for (const delay of [1, 2, 3, 5]) {
  for (const first of ['bank', 'card']) {
    let twice = 0; const N = 10;
    for (let i = 0; i < N; i++) {
      const w = await cardWorld('i009w', { purchase: '250.00' });
      const sid = (await w.statements()).find((s) => Number(s.outstanding) > 0).id;
      const pb = await w.preview(BANK, w.bank); const pc = await w.preview(CARD_FILE, w.cardAcc);
      const bank = () => w.confirm(pb.batchId, [{ recordId: pb.records[0].id, categoryId: w.exp }]);
      const card = () => w.confirm(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: w.bank, statementId: sid }]);
      const [x, y] = first === 'bank' ? [bank, card] : [card, bank];
      const a = x(); await new Promise((r) => setTimeout(r, delay)); const b = y(); await Promise.all([a, b]);
      if (balance(w.bank)[0] === '-200.00') twice++;
    }
    log(`delay ${delay}ms, ${first} first: ${twice}/${N}`);
  }
}
process.exit(0);
