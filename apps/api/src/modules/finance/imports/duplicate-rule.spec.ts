import { describe, expect, it } from 'vitest';
import { comparableText, duplicateRule, type FileLine, type StandingCopy } from './duplicate-rule';
import { assignLinkCandidates } from './reconciliation';
import { reasonText } from './reason';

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
const other = (day: string) => new Date(`2026-11-${day}T00:00:00.000Z`);

describe('equal lines are counted', () => {
  const file = [line('a', 2), line('b', 3), line('c', 4)];

  it('calls nothing a duplicate when the account holds nothing', () => {
    const judge = duplicateRule(file, []);
    expect(file.map((l) => judge(l.id).duplicate)).toEqual([null, null, null]);
  });

  it('calls as many lines duplicates as other imports hold, from the top of the file', () => {
    const judge = duplicateRule(file, [copy('x'), copy('y')]);
    expect(file.map((l) => judge(l.id).duplicate !== null)).toEqual([true, true, false]);
    expect(file.map((l) => judge(l.id).accepted)).toEqual([false, false, true]);
  });

  it('never exceeds the number of lines of the file, whatever other previews did', () => {
    // One copy from another batch and two already imported from this one.
    const judge = duplicateRule(file, [copy('x'), copy('b', { sameBatch: true }), copy('c', { sameBatch: true })]);
    expect(judge('b').accepted).toBe(false);
  });

  it('does not let its own imports turn a later line into a duplicate', () => {
    const judge = duplicateRule(file, [copy('c', { sameBatch: true }), copy('b', { sameBatch: true })]);
    expect(judge('a')).toMatchObject({ duplicate: null, accepted: true });
  });
});

describe('compared text', () => {
  it('ignores case, accents and punctuation', () => {
    expect(comparableText('  CAFÉ,  Sintético! ')).toBe(comparableText('cafe sintetico'));
  });

  it('keeps letters of other scripts apart', () => {
    expect(comparableText('Магазин')).not.toBe(comparableText('Аптека'));
    expect(comparableText('がっこう')).not.toBe(comparableText('かっこう'));
    expect(comparableText('***')).not.toBe(comparableText('+++'));
  });

  it('keeps currencies apart', () => {
    expect(duplicateRule([line('a', 2)], [copy('x', { currency: 'BRL' })])('a').duplicate).toBeNull();
  });
});

describe('bank identifier', () => {
  const rewritten = line('a', 2, { externalId: 'R1', date: other('20'), description: 'Texto reescrito' });

  it('decides alone for the same value and currency', () => {
    expect(duplicateRule([rewritten], [copy('x', { externalId: 'R1' })])('a').duplicate?.of).toBe('x');
  });

  it('does not call a recurring charge with a constant identifier a duplicate (financial audit, FIN-014)', () => {
    const nextMonth = line('a', 2, { externalId: 'MANDATE', date: new Date('2026-12-03T00:00:00.000Z') });
    const judged = duplicateRule([nextMonth], [copy('x', { externalId: 'MANDATE' })])('a');
    expect(judged).toMatchObject({ duplicate: null, accepted: true, doubt: { of: 'x' } });
    expect(judged.doubt!.needsDeclaration).toBeUndefined();
    expect(reasonText(judged.doubt!.reason)).toContain('MANDATE');
  });

  it('only raises a doubt for another value', () => {
    const judged = duplicateRule([rewritten], [copy('x', { externalId: 'R1', amount: '-9' })])('a');
    expect(judged).toMatchObject({ duplicate: null, accepted: true, doubt: { of: 'x' } });
  });

  it('is not used when the file repeats it with other contents', () => {
    const file = [rewritten, line('b', 3, { externalId: 'R1' })];
    const judge = duplicateRule(file, [copy('x', { externalId: 'R1', date: other('01') })]);
    expect(judge('a')).toMatchObject({ duplicate: null, accepted: true, doubt: null });
    expect(reasonText(judge('a').identifierWarning!)).toContain('R1');
    expect(judge('b').duplicate).toBeNull();
  });

  it('is not used when the history shows it with two contents', () => {
    const history = [copy('x', { externalId: 'R1' }), copy('y', { externalId: 'R1', date: other('10') })];
    expect(duplicateRule([rewritten], history)('a').duplicate).toBeNull();
  });

  it('a same movement that comes with another identifier is a doubt to confirm, never decided alone (senior review, 01 IMP-R04)', () => {
    // A bank that regenerates its identifiers on each download: the same movement, a new identifier.
    const judged = duplicateRule([line('a', 2, { externalId: 'NEW' })], [copy('x', { externalId: 'OLD' })])('a');
    expect(judged).toMatchObject({ duplicate: null, doubt: { of: 'x' } });
    expect(reasonText(judged.doubt!.reason)).toContain('OLD');
  });

  it('keeps two equal purchases with identifiers of their own', () => {
    expect(duplicateRule([line('a', 2, { externalId: 'NEW' })], [copy('x', { externalId: 'OLD' })])('a').duplicate).toBeNull();
    expect(duplicateRule([line('a', 2, { externalId: 'NEW' })], [copy('x')])('a').duplicate?.of).toBe('x');
  });
});

describe('one movement, one line', () => {
  const day = (d: string) => other(d);

  it('gives a movement to the closest line and never to two', () => {
    const candidates = [{ transactionId: 't1', date: day('10') }];
    const result = assignLinkCandidates([
      { recordId: 'far', lineNumber: 2, date: day('09'), candidates },
      { recordId: 'near', lineNumber: 3, date: day('10'), candidates },
    ]);
    expect([...result.keys()]).toEqual(['near']);
  });

  it('serves the next line another movement when its closest one is taken', () => {
    const candidates = [
      { transactionId: 't1', date: day('10') },
      { transactionId: 't2', date: day('11') },
    ];
    const result = assignLinkCandidates([
      { recordId: 'a', lineNumber: 2, date: day('10'), candidates },
      { recordId: 'b', lineNumber: 3, date: day('10'), candidates },
    ]);
    expect([result.get('a')?.transactionId, result.get('b')?.transactionId]).toEqual(['t1', 't2']);
  });
});
