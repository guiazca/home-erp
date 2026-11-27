import { world, csv, balance, ledger, must, sql } from './lib.mjs';
export async function cardWorld(tag, { purchase = '100.00', purchaseDate = '2026-10-10' } = {}) {
  const w = await world(tag);
  w.cardObj = await w.card('Cartao QA', 'EUR', 25, 5);
  w.cardAcc = w.cardObj.accountId;
  if (purchase) must(await w.c.post('/transactions/expense', { cardId: w.cardObj.id, categoryId: w.exp, amount: purchase, currency: 'EUR', date: purchaseDate, description: 'COMPRA NO CARTAO QA' }));
  w.statements = async () => must(await w.c.get(`/cards/${w.cardObj.id}/statements`));
  w.payments = () => sql(`select count(*), coalesce(sum(p.amount),0)::numeric(20,2) from postings p join transactions t on t.id=p."transactionId" where p."accountId"='${w.cardAcc}' and t.kind='CARD_PAYMENT' and t.status<>'CANCELLED'`)[0];
  w.lines = () => sql(`select (select count(*) from transactions t where t."householdId"=a."householdId" and t.kind='CARD_PAYMENT' and t.status<>'CANCELLED') from financial_accounts a where a.id='${w.cardAcc}'`)[0];
  return w;
}
export const CARD_FILE = csv(['2026-10-28;PAGAMENTO RECEBIDO QA;100.00']);
export const CARD_FILE_OVERLAP = csv(['2026-10-28;PAGAMENTO RECEBIDO QA;100.00', '2026-10-30;LOJA QA NOVA;-7.00']);
export const stm = (s) => s.map((x) => ({ close: x.closingDate, total: x.total ?? x.totalAmount, paid: x.paidAmount ?? x.paid, out: x.outstanding, carried: x.creditBroughtForward, applied: x.creditApplied }));
export { balance, ledger, must };
