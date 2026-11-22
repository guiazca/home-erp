import { describe, it } from 'vitest';

/**
 * Cenários de reembolsos — escritos ANTES da implementação (docs/plans/10-reembolsos-desenho.md,
 * secção 7). São `it.todo`: aparecem como pendentes e passam a testes reais quando a
 * funcionalidade for aprovada e implementada. Nada aqui executa lógica.
 */
describe('refund links: rules', () => {
  it.todo('R1 linking a credit to an expense lowers the net expense and keeps gross and refund visible');
  it.todo('R2 partial and multiple refunds sum to at most the gross; the one that would exceed it is refused');
  it.todo('R3 two simultaneous links that together exceed the gross: exactly one succeeds, no 5xx');
  it.todo('R4 an already linked credit cannot be linked again, not even concurrently');
  it.todo('R5 different currencies are refused; EUR and BRL never mix');
  it.todo('R6 cancelled expense or credit refused; cancelling an expense with an active link is refused');
  it.todo('R7 unlinking preserves the row (unlinkedAt, reason, actor) and restores the net expense');
});

describe('refund links: existing behaviour must not change', () => {
  it.todo('H1 an unidentified credit stays INCOME and keeps counting as income; nothing links it automatically');
  it.todo('H2 old CSV imports and confirmations keep working unchanged');
  it.todo('H3 linking or unlinking changes no existing transaction, posting or category (non-empty snapshot compare)');
  it.todo('H4 account balances are identical before and after linking or unlinking');
});

describe('refund links: analysis', () => {
  it.todo('A1 monthly report: income excludes the linked credit; category net = gross - refund; totals per currency');
  it.todo('A2 no double counting: a linked credit is never counted as income and as an expense reduction');
  it.todo('A3 budget shows gross, refunded and net per category and currency (per owner decision Q1)');
  it.todo('A4 card refund: statement total decreases through postings and category analysis reduces the original expense');
});

describe('refund links: isolation and audit', () => {
  it.todo('I1 household B cannot link, unlink or read links of A, nor link a B credit to an A expense');
  it.todo('I2 every link/unlink writes an audit event in the same transaction; a mid-way failure leaves nothing');
});
