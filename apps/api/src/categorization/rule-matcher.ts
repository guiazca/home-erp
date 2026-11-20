import { normalizeDescription } from '../imports/csv-parser';

/**
 * Motor determinístico de regras de categorização. Sem IA: a mesma descrição e
 * as mesmas regras dão sempre a mesma categoria.
 */
export const MATCH_TYPES = ['CONTAINS', 'STARTS_WITH', 'EQUALS'] as const;
export type MatchType = (typeof MATCH_TYPES)[number];

export interface MatchableRule {
  matchType: string;
  pattern: string;
}

export function matchesRule(rule: MatchableRule, description: string): boolean {
  const haystack = normalizeDescription(description);
  const needle = normalizeDescription(rule.pattern);
  if (!needle) return false;
  switch (rule.matchType) {
    case 'EQUALS':
      return haystack === needle;
    case 'STARTS_WITH':
      return haystack.startsWith(needle);
    case 'CONTAINS':
      return haystack.includes(needle);
    default:
      return false;
  }
}

/** Primeira regra que corresponde; `rules` já vêm ordenadas por prioridade. */
export function firstMatchingRule<T extends MatchableRule>(rules: T[], description: string): T | null {
  return rules.find((r) => matchesRule(r, description)) ?? null;
}

/**
 * Propõe um padrão a partir de uma descrição de movimento: mantém as primeiras
 * palavras e descarta números de documento/referência, que mudam de movimento
 * para movimento. Devolve null se não sobrar nada útil.
 */
export function proposePattern(description: string): string | null {
  const words = normalizeDescription(description)
    .split(' ')
    .filter((w) => w.length > 0 && !/\d/.test(w));
  const kept = words.slice(0, 3).join(' ');
  return kept.length >= 3 ? kept : null;
}
