import type { Outcome } from './plan';

/** From a store page to the background, and the only answer it gives. */
export type PageMessage =
  { type: 'ready' } | { type: 'ask-person' } | { type: 'person-done' } | { type: 'show-tab' } | { type: 'result'; outcome: Outcome };
export type ReadyAnswer = { claim: boolean };

/** From the popup to the background. */
export type PopupMessage = { type: 'check-now' } | { type: 'sync-erp' };
