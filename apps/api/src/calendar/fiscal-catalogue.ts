/**
 * Reference catalogue of annual tax obligations, by country (BR and PT).
 *
 * Structural data only: ids, scope, month and check date. The display texts (name,
 * note, official link) live in the frontend catalogue (packages/i18n, key
 * `calendar:fiscal.obligations.<id>`), per ADR-0036. There is no calculation rule
 * here and the calendar only shows a notice that the user activates and then edits.
 *
 * When `approxMonth` is null there is no verified month: the user picks the date.
 * The date the app proposes is always approximate; the user can change it.
 */
export const FISCAL_COUNTRIES = ['BR', 'PT'] as const;
export type FiscalCountry = (typeof FISCAL_COUNTRIES)[number];

export interface FiscalObligation {
  /** Stable id, used in the idempotency key and as the i18n key. Lower case, digits and hyphens. */
  id: string;
  country: FiscalCountry;
  /** Who defines the obligation: the Union, the state or the municipality. */
  scope: 'NATIONAL' | 'STATE' | 'MUNICIPAL';
  /** Approximate month (1–12), or null when no month has been verified. */
  approxMonth: number | null;
  /** Date (YYYY-MM-DD) on which the information was compared with the official source. */
  checkedOn: string;
}

const CHECKED_ON = '2026-12-23';

export const FISCAL_CATALOGUE: readonly FiscalObligation[] = [
  { id: 'br-irpf', country: 'BR', scope: 'NATIONAL', approxMonth: 3, checkedOn: CHECKED_ON },
  { id: 'br-ipva', country: 'BR', scope: 'STATE', approxMonth: 1, checkedOn: CHECKED_ON },
  { id: 'br-iptu', country: 'BR', scope: 'MUNICIPAL', approxMonth: 1, checkedOn: CHECKED_ON },
  { id: 'pt-irs', country: 'PT', scope: 'NATIONAL', approxMonth: null, checkedOn: CHECKED_ON },
  { id: 'pt-imi', country: 'PT', scope: 'NATIONAL', approxMonth: 5, checkedOn: CHECKED_ON },
  { id: 'pt-iuc', country: 'PT', scope: 'NATIONAL', approxMonth: null, checkedOn: CHECKED_ON },
];
