import { describe, expect, it } from 'vitest';
import { textOrCode } from '../http/error-catalog';

/**
 * ADR-0036: these inbox texts moved from inbox.controller.ts to packages/i18n. Each
 * expectation is the original sentence, written by hand, so the wording and the
 * spacing cannot drift without this test failing. The legacy title is also the key
 * the inbox deduplicates on for alerts stored before the benefit copy existed.
 */
describe('inbox texts moved to the catalog keep their pt-PT wording', () => {
  it('legacy benefit validity title, with the ISO date as it was stored', () => {
    expect(
      textOrCode('INBOX_BENEFIT_VALIDITY_LEGACY_TITLE', { validUntil: '2026-12-28', cardName: 'QA Refeicao' }),
    ).toBe('Saldo alimentação a expirar em 2026-12-28: QA Refeicao');
  });

  it('uncategorized transaction title, with the description inserted as written', () => {
    expect(textOrCode('INBOX_UNCATEGORIZED_TITLE', { description: 'Supermercado Teste' })).toBe(
      'Por categorizar: Supermercado Teste',
    );
  });

  it('uncategorized transaction description, with the ISO date as it was stored', () => {
    expect(textOrCode('INBOX_UNCATEGORIZED_DESCRIPTION', { date: '2026-12-20' })).toBe(
      'Transação de 2026-12-20 sem categoria.',
    );
  });

  it('a user-typed description is inserted as written, never expanded as a placeholder', () => {
    expect(textOrCode('INBOX_UNCATEGORIZED_TITLE', { description: '{{date}} {{description}}' })).toBe(
      'Por categorizar: {{date}} {{description}}',
    );
  });
});
