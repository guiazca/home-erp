import { describe, expect, it } from 'vitest';
import { textOrCode } from '../../shared/error-catalog';

/**
 * ADR-0036: these texts moved from calendar.service.ts to packages/i18n. Each
 * expectation is the original literal, written by hand, so the wording and the
 * spacing cannot drift without this test failing.
 */
describe('calendar texts moved to the catalog keep their pt-PT wording', () => {
  it('open statement cycle: the amount can still change', () => {
    expect(textOrCode('CALENDAR_STATEMENT_CYCLE_OPEN')).toBe('Ciclo ainda aberto: o valor pode mudar.');
  });

  it('series ended: audit reason is the whole sentence with the date', () => {
    expect(textOrCode('CALENDAR_SERIES_ENDED_UNTIL', { date: '2026-11-26' })).toBe('até 2026-11-26');
  });
});
