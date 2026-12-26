import { describe, expect, it } from 'vitest';
import { duplicateRule, type FileLine, type StandingCopy } from './duplicate-rule';
import { reasonText } from './reason';

/**
 * TRC-013 (D9): New behavior for exact duplicates
 *
 * When reimporting the same file:
 * - Exact duplicates (all data identical) → automatically discard, don't reject
 * - Similar lines (parecidas, but different) → still reject with D9 (require declaration)
 */
describe('TRC-013 (D9): Exact duplicate handling', () => {
  const line = (id: string, lineNumber: number, over: Partial<FileLine> = {}): FileLine => ({
    id,
    lineNumber,
    date: new Date('2026-11-03T00:00:00.000Z'),
    amount: '-2.5',
    currency: 'EUR',
    description: 'Cafe sintetico',
    externalId: null,
    ...over,
  });

  const copy = (id: string, over: Partial<StandingCopy> = {}): StandingCopy => ({
    ...line(id, 0),
    sameBatch: false,
    ...over,
  });

  describe('duplicate-rule detection (unit level)', () => {
    describe('exact duplicate (all data identical)', () => {
      it('marks line as not accepted when same account holds identical line', () => {
        const file = [line('a', 1)];
        const existing = [copy('x')]; // Exact same: date, amount, currency, description

        const judge = duplicateRule(file, existing);
        const result = judge('a');

        expect(result.duplicate).not.toBeNull();
        expect(result.duplicate?.of).toBe('x');
        expect(result.accepted).toBe(false);
        expect(result.duplicate).not.toBeNull();
        expect(result.accepted).toBe(false);
      });

      it('provides reason for exact duplicate', () => {
        const file = [line('a', 1)];
        const existing = [copy('x')];

        const judge = duplicateRule(file, existing);
        const result = judge('a');

        expect(reasonText(result.duplicate!.reason)).toContain('idêntico já importado');
      });

      it('prevents duplicate when reimporting the same file after navigation', () => {
        // Scenario: User imports file on 2026-11-01 successfully
        // Then navigates away and back
        // Then imports the same file again (same data)
        // Expected: exact same lines should be detected as duplicates

        const file = [line('a', 1)];
        const alreadyImported = [copy('existing-import', { sameBatch: false })];

        const judge = duplicateRule(file, alreadyImported);
        expect(judge('a').accepted).toBe(false);
        expect(judge('a').duplicate).not.toBeNull();
      });
    });

    describe('similar line (not exact duplicate, but parecida)', () => {
      it('marks line as accepted when date or description differs', () => {
        // Even with same amount and currency, if date/description differ → not a duplicate
        const file = [line('a', 1)];
        const existing = [copy('x', { description: 'Cafe diferente' })];

        const judge = duplicateRule(file, existing);
        const result = judge('a');

        // Expected: different description means not an exact duplicate
        expect(result.duplicate).toBeNull();
        expect(result.accepted).toBe(true);
      });

      it('detects doubt when identifier matches but amount differs', () => {
        // Bank identifier matches but amount is different → doubt, not duplicate
        const file = [line('a', 1, { externalId: 'REF123' })];
        const existing = [copy('x', { externalId: 'REF123', amount: '-5.0' })];

        const judge = duplicateRule(file, existing);
        const result = judge('a');

        // Expected: not duplicate, but doubt
        expect(result.duplicate).toBeNull();
        expect(result.doubt).not.toBeNull();
      });
    });
  });

  describe('confirmation verdict (pure rule; the service response is not covered here)', () => {
    it('automatically discards exact duplicates without throwing exceptions', () => {
      // Exact duplicates are discarded without asking for a declaration: the line is not
      // accepted, and no doubt (the D9 declaration request) is raised for it.
      const judge = duplicateRule([line('a', 1)], [copy('x')]);
      const result = judge('a');

      expect(result.accepted).toBe(false);
      expect(result.doubt).toBeNull();
    });

    it('raises a doubt when the bank identifier repeats on a movement of another value (D9)', () => {
      const judge = duplicateRule(
        [line('a', 1, { externalId: 'BANK-1', amount: '-2.5' })],
        [copy('x', { externalId: 'BANK-1', amount: '-9.0' })],
      );
      const result = judge('a');

      expect(result.doubt?.of).toBe('x');
    });

    // Pending: the response that reports silently discarded lines is produced by
    // ImportsService.confirm, so it needs an integration test (IMP-T05 / IMP-T08).
    it.todo('reports silently discarded exact duplicates in the confirmation response (service level)');
  });
});
