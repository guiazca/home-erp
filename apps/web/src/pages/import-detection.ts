import type { Account } from "../lib/api";

/** Contas que recebem extratos: de dinheiro e de cartão de crédito. */
export const isImportTarget = (a: Account): boolean =>
  (a.kind === "ASSET" && a.type !== "MEAL_BENEFIT") || a.type === "CREDIT_CARD";

/**
 * Pista de apresentação sobre o layout dos extratos brasileiros, só para saltar
 * o passo de mapeamento. Quem decide, e valida, é o servidor (`detectedBank`).
 */
export function hintBrazilBank(text: string): string | null {
  for (const line of text.split(/\r?\n/).slice(0, 40)) {
    if (
      /^"?Data"?[,;]/i.test(line) &&
      /Detalhes/i.test(line) &&
      /Valor/i.test(line)
    ) {
      return "Banco do Brasil";
    }
    if (
      /^"?Data"?;/i.test(line) &&
      /Hist.{0,3}rico/i.test(line) &&
      /Cr.{0,3}dito/i.test(line)
    ) {
      return "Bradesco";
    }
  }
  return null;
}

/** Adivinha a coluna pelo nome. É só uma sugestão — o utilizador confirma. */
export function guessColumn(headers: string[], needles: string[]): string | undefined {
  return headers.find((header) => {
    const normalized = header.toLowerCase();
    return needles.some((needle) => normalized.includes(needle));
  });
}
