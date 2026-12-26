/**
 * Contrato de um tema da instalação (ADR-0042). Verifica a forma; o contraste é
 * verificado em src/ui/contrast.test.ts.
 *
 * O que um tema tem de ter:
 *  - um único bloco `:root[data-theme='<id>']`, e nada mais;
 *  - só primitivos (--brand-*, --slate-*) que existam em styles.css (sem gralhas);
 *  - cada primitivo com cor em hex (#rgb, #rrggbb ou #rrggbbaa);
 *  - todos os primitivos que a camada semântica usa (derivados de styles.css, não de uma lista).
 *    O seletor de tema continua a avisar em runtime para temas montados sem o contrato.
 */

export const PRIMITIVE = /^--(brand|slate)-[a-z0-9-]+$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Primitivos que os tokens semânticos usam (em qualquer var()). */
export function primitivesRequired(styles: string): Set<string> {
  return new Set([...stripComments(styles).matchAll(/var\((--(?:brand|slate)-[a-z0-9-]+)\)/g)].map((m) => m[1]!));
}

/** Primitivos que styles.css define (existem). */
export function primitivesDefined(styles: string): Set<string> {
  return new Set([...stripComments(styles).matchAll(/(--(?:brand|slate)-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
}

export function checkTheme(id: string, css: string, required: Set<string>, defined: Set<string>): string[] {
  const errors: string[] = [];
  const source = stripComments(css);
  const selector = new RegExp(`:root\\[data-theme='${id}'\\]\\s*\\{([^}]*)\\}`);
  const match = selector.exec(source);
  if (!match) return [`falta o bloco :root[data-theme='${id}'] { … }`];
  const rest = source.replace(match[0], '').trim();
  if (rest) errors.push(`conteúdo fora do bloco do tema: ${rest.slice(0, 60)}…`);

  const seen = new Map<string, number>();
  for (const decl of match[1]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    const name = decl[1]!;
    const value = decl[2]!.trim();
    seen.set(name, (seen.get(name) ?? 0) + 1);
    if (!PRIMITIVE.test(name)) errors.push(`${name}: só primitivos --brand-* ou --slate-* podem ser sobrepostos`);
    else if (!defined.has(name)) errors.push(`${name}: não existe em styles.css (gralha?)`);
    if (!HEX.test(value)) errors.push(`${name}: valor "${value}" não é hex (#rgb, #rrggbb ou #rrggbbaa)`);
  }
  for (const [name, count] of seen) if (count > 1) errors.push(`${name}: definido ${count} vezes`);
  const missing = [...required].filter((name) => !seen.has(name)).sort();
  if (missing.length) errors.push(`faltam primitivos usados pela camada semântica: ${missing.join(', ')}`);
  return errors;
}
