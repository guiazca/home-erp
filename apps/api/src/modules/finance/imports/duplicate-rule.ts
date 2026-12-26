import { reason, type Reason } from './reason';

/**
 * The one duplicate rule, used by the preview and by the confirmation. Pure: the
 * callers read the lines of the file and the active copies on the account.
 *
 * Lines are counted, never collapsed: a file that shows a line N times may leave
 * up to N copies of it on the account. The verdict does not depend on the order
 * in which the lines are confirmed.
 */
export interface LineContent {
  id: string;
  date: Date | null;
  /** Canonical decimal string. */
  amount: string | null;
  currency: string;
  description: string | null;
  externalId: string | null;
}

export interface FileLine extends LineContent {
  lineNumber: number;
}

/** An imported line that still stands for a movement of the account. */
export interface StandingCopy extends LineContent {
  sameBatch: boolean;
}

export interface LineJudgement {
  /** Preview: the account already holds this occurrence, from another import. */
  duplicate: { of: string; reason: Reason } | null;
  /** Confirmation: the line may be imported without a separate-movement statement. */
  accepted: boolean;
  /** The bank identifier is known on a movement of another value: only a person can tell. */
  doubt: { of: string; reason: Reason; needsDeclaration?: true } | null;
  /** Set when the bank identifier repeats and was therefore not used. */
  identifierWarning: Reason | null;
}

/**
 * Text as compared: no case, Latin accents or punctuation. Letters and digits of
 * every script stay, so two different texts do not both become empty.
 *
 * Quotes are removed, not turned into a space: the reader used until R2.6
 * deleted the ones inside an unquoted field, so stored lines may not have them.
 */
export function comparableText(value: string | null): string {
  const text = (value ?? '').replaceAll('"', '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase();
  // A text made only of symbols is compared as written.
  return text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim() || text.trim();
}

const sameMoney = (a: LineContent, b: LineContent) => a.amount === b.amount && a.currency.toUpperCase() === b.currency.toUpperCase();

/**
 * How far apart two downloads may date one movement and still share its identifier. Beyond it,
 * an equal identifier and value is a recurring charge with a constant reference, not the same
 * money (financial audit, FIN-014). Below the shortest month, so a monthly debit is never dropped.
 */
const IDENTIFIER_WINDOW_MS = 20 * 86_400_000;
const near = (a: LineContent, b: LineContent) =>
  !a.date || !b.date || Math.abs(a.date.getTime() - b.date.getTime()) <= IDENTIFIER_WINDOW_MS;

/** Date, value, currency and text; null for a line that was not fully read. */
export function lineKey(line: LineContent): string | null {
  if (!line.date || line.amount === null) return null;
  return JSON.stringify([line.date.toISOString().slice(0, 10), line.amount, line.currency.toUpperCase(), comparableText(line.description)]);
}

const NOTHING: LineJudgement = { duplicate: null, accepted: true, doubt: null, identifierWarning: null };

function group<T extends LineContent>(rows: T[], keyOf: (row: T) => string | null) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const list = map.get(key);
    if (list) list.push(row);
    else map.set(key, [row]);
  }
  return map;
}

const distinct = (rows: LineContent[]) => new Set(rows.map(lineKey)).size;

/**
 * The file side of the rule, built once: a file's lines never change. The
 * returned function judges them against the copies standing at that moment.
 */
export function fileDuplicateRule(file: FileLine[]) {
  const ordered = [...file].sort((a, b) => a.lineNumber - b.lineNumber);
  const keys = new Map(ordered.map((l) => [l.id, lineKey(l)]));
  const keyOfLine = (l: FileLine) => keys.get(l.id)!;
  const fileByKey = group(ordered, keyOfLine);
  const fileById = group(ordered, (l) => (keyOfLine(l) === null ? null : l.externalId));
  const positions = new Map<string, number>();
  for (const lines of fileByKey.values()) lines.forEach((l, i) => positions.set(l.id, i + 1));
  const idPositions = new Map<string, number>();
  for (const lines of fileById.values()) lines.forEach((l, i) => idPositions.set(l.id, i + 1));
  const byLineId = new Map(ordered.map((l) => [l.id, l]));
  const repeatedInFile = new Set([...fileById].filter(([, lines]) => new Set(lines.map(keyOfLine)).size > 1).map(([id]) => id));

  return (copies: StandingCopy[]) => {
    const copiesByKey = group(copies, lineKey);
    const copiesById = group(copies, (c) => c.externalId);
    // An identifier shown with two contents, in this file or before, identifies nothing.
    const repeated = new Map<string, boolean>();
    const isRepeated = (id: string) => {
      let known = repeated.get(id);
      if (known === undefined) {
        known = repeatedInFile.has(id) || distinct((copiesById.get(id) ?? []).filter((c) => !c.sameBatch)) > 1;
        repeated.set(id, known);
      }
      return known;
    };

    /** r > E, and E + S < N: the k-th occurrence is new, and the file's count is never exceeded. */
    const count = (position: number, total: number, found: StandingCopy[]) => {
      const earlier = found.filter((c) => !c.sameBatch);
      const duplicateOf = position <= earlier.length ? earlier[position - 1]!.id : null;
      return { duplicateOf, accepted: duplicateOf === null && found.length < total };
    };

    return (lineId: string): LineJudgement => {
      const line = byLineId.get(lineId);
      const key = line ? keyOfLine(line) : null;
      if (!line || key === null) return NOTHING;
      const trusted = line.externalId !== null && !isRepeated(line.externalId) ? line.externalId : null;
      const identifierWarning =
        line.externalId !== null && trusted === null ? reason('IMPORT_REASON_IDENTIFIER_UNTRUSTED', { identifier: line.externalId }) : null;

      // With an identifier of its own, a line can only repeat copies imported without any.
      const sameContent = (copiesByKey.get(key) ?? []).filter((c) => trusted === null || c.externalId === null || c.externalId === trusted);
      const byKey = count(positions.get(line.id)!, fileByKey.get(key)!.length, sameContent);

      let byId = { duplicateOf: null as string | null, accepted: true };
      let doubt: LineJudgement['doubt'] = null;
      if (trusted !== null) {
        const known = copiesById.get(trusted) ?? [];
        const sameValue = known.filter((c) => sameMoney(c, line));
        const equalMoney = sameValue.filter((c) => near(c, line));
        byId = count(idPositions.get(line.id)!, fileById.get(trusted)!.length, equalMoney);
        const other = known.find((c) => !c.sameBatch);
        if (equalMoney.length === 0 && other) {
          const code =
            sameValue.length > 0 ? 'IMPORT_REASON_IDENTIFIER_IMPORTED_OTHER_DATE' : 'IMPORT_REASON_IDENTIFIER_IMPORTED_OTHER_VALUE';
          doubt = { of: other.id, reason: reason(code, { identifier: trusted }) };
        }
        // The same movement under another identifier: a bank that regenerates identifiers on each
        // download. Not decided alone, because two equal purchases can both be real (senior review, 01 IMP-R04).
        const sameUnderOther = (copiesByKey.get(key) ?? []).find((c) => !c.sameBatch && c.externalId !== null && c.externalId !== trusted);
        if (doubt === null && sameUnderOther && byId.duplicateOf === null) {
          doubt = {
            of: sameUnderOther.id,
            reason: reason('IMPORT_REASON_SAME_MOVEMENT_OTHER_IDENTIFIER', { other: sameUnderOther.externalId! }),
            // It may be the same money: it books only when the person says it is another movement.
            needsDeclaration: true,
          };
        }
      }

      const duplicate = byId.duplicateOf
        ? { of: byId.duplicateOf, reason: reason('IMPORT_REASON_IDENTIFIER_IMPORTED', { identifier: trusted! }) }
        : byKey.duplicateOf
          ? { of: byKey.duplicateOf, reason: reason('IMPORT_REASON_IDENTICAL_IMPORTED') }
          : null;
      return { duplicate, accepted: byKey.accepted && byId.accepted, doubt, identifierWarning };
    };
  };
}

/** Judges lines of one file against the copies already standing on its account. */
export function duplicateRule(file: FileLine[], copies: StandingCopy[]) {
  return fileDuplicateRule(file)(copies);
}
