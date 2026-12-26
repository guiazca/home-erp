import type { ImportPreview, PreviewRecord } from '../../../lib/api';
import type { FileAccounting } from './import-outcome';

export type Preview = ImportPreview & FileAccounting;

/** A manual movement this line may be linked to; a card payment has its own choice. */
export const linkOffer = (r: PreviewRecord) => (r.linkCandidate && !r.recordedCardPayment && !r.cardCredit ? r.linkCandidate : null);
