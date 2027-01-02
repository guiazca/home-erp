import type { AlertDraft } from '../../../platform/alerts/alert-source';
import type { BudgetCurrencyStatus } from '../budgets/budgets.service';

/** The two limits the household is warned about: most of the budget used, and all of it (or more). */
export const BUDGET_WARN_PERCENT = 80;
export const BUDGET_OVER_PERCENT = 100;

/**
 * Budget lines of the month that are at 80% or more. One alert per line and step: a line at 80% gives the ":80"
 * key, and once it reaches 100% that alert closes and the ":100" one opens, as the other steps do. The name is the
 * category's name; the household sees it, as it sees the budget itself. Nothing is said about money.
 */
export function budgetAlertDrafts(currencies: readonly BudgetCurrencyStatus[], periodFrom: string): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const { currency, lines } of currencies) {
    for (const line of lines) {
      if (line.status === 'OK') continue;
      const percent = line.status === 'OVER' ? BUDGET_OVER_PERCENT : BUDGET_WARN_PERCENT;
      drafts.push({
        key: `budget:${line.categoryId}:${currency}:${periodFrom}:${percent}`,
        kind: 'BUDGET_LIMIT',
        params: { name: line.categoryName, percent: String(percent) },
        link: '/orcamento',
      });
    }
  }
  return drafts;
}
