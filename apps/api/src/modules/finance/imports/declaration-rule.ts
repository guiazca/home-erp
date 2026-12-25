import type { DuplicateVerdict } from './import-preview';
import type { CardLineKind } from './card-lines';

/**
 * Whether a line needs a declaration (a «separate movement» choice) before it
 * books. Decided from the verdict and, for a card line, the kind the person chose.
 * The confirmation enforces the same rule; this is the answer the preview gives.
 *
 * Not covered here, and still decided by the confirmation alone: lines refused
 * for an existing card payment or a recent movement (they depend on the ledger
 * at confirmation time).
 */
export function declarationNeeded(verdict: DuplicateVerdict, cardKind: CardLineKind | null): boolean {
  if (verdict !== 'EXACT') return false;
  // Linking a card payment books nothing, so it needs no declaration.
  if (cardKind === 'PAYMENT') return false;
  return true;
}
