import type { AlertDraft } from '../../../platform/alerts/alert-source';
import { addDays, formatIso } from '../../../shared/dates';

/** Maturities are announced this far ahead, in two steps: 30 days, then 7. */
export const INVESTMENT_ALERT_DAYS = 30;
const CLOSE_STEP_DAYS = 7;

export interface InvestmentMaturityRow {
  id: string;
  name: string;
  maturityDate: Date;
}

/**
 * Investments whose maturity is in the next 30 days, counted from `today` (civil days, UTC-midnight like the rest).
 * Only the nearest step is reported: 7 days or fewer gives the ":7" key, otherwise ":30". Moving from one step to
 * the other is a new alert, as with contracts. Assets have no holder, so the whole household sees them.
 */
export function investmentAlertDrafts(rows: readonly InvestmentMaturityRow[], today: Date): AlertDraft[] {
  const last = addDays(today, INVESTMENT_ALERT_DAYS);
  const drafts: AlertDraft[] = [];
  for (const row of rows) {
    const date = formatIso(row.maturityDate);
    if (row.maturityDate < today || row.maturityDate > last) continue;
    const step = row.maturityDate <= addDays(today, CLOSE_STEP_DAYS) ? CLOSE_STEP_DAYS : INVESTMENT_ALERT_DAYS;
    drafts.push({
      key: `investment:${row.id}:${date}:${step}`,
      kind: 'INVESTMENT_MATURITY',
      params: { name: row.name, date },
      link: '/investimentos',
    });
  }
  return drafts;
}
