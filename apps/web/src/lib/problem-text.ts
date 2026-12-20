import i18next from '../i18n';
import type { ProblemDetails } from './api';

/**
 * Texto do catálogo `errors` para um código estável da API (ADR-0036, ponto 3), ou
 * `null` quando não há código ou o catálogo não o conhece. Quem chama mostra então o
 * texto que a API enviou, que é o caso das mensagens personalizadas de um DTO.
 */
export function catalogText(
  code: string | null | undefined,
  params?: Record<string, string | number>,
): string | null {
  if (!code || !i18next.exists(code, { ns: 'errors' })) return null;
  return i18next.t(code, { ns: 'errors', ...params });
}

/**
 * Mensagens de cada campo de um problema, traduzidas pelo código quando o catálogo o
 * conhece. Sem `fieldCodes` (API antiga), devolve as mensagens tal como chegam.
 */
export function translatedFieldMessages(problem: Partial<ProblemDetails>): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(problem.errors ?? {}).map(([field, messages]) => {
      const codes = problem.fieldCodes?.[field] ?? [];
      return [field, messages.map((text, index) => catalogText(codes[index]) ?? text)] as const;
    }),
  );
}
