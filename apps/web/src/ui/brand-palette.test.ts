import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The brand palette from the owner's brand sheet (Home ERP by Guiazca, "Paleta de Cores").
// These tests keep the stylesheet and the brand SVGs in step with that sheet.

const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const brandSvg = (file: string) =>
  readFileSync(fileURLToPath(new URL(`../../public/brand/${file}`, import.meta.url)), 'utf8').toLowerCase();

/** Value of a custom property declared in the :root block (first declaration wins). */
function rootValue(name: string): string {
  const start = css.indexOf(':root {');
  const block = css.slice(start, css.indexOf('}', start));
  const match = new RegExp(`${name}:\\s*([^;]+);`).exec(block);
  if (!match) throw new Error(`token em falta: ${name}`);
  return match[1]!.trim().toLowerCase();
}

describe('paleta da marca (folha de cores)', () => {
  const sheet: [token: string, hex: string, role: string][] = [
    ['--brand-navy', '#121c30', 'Azul Profundo — primária / fundo'],
    ['--brand-teal', '#16b8a6', 'Turquesa — primária / destaque'],
    ['--brand-teal-ink', '#087f76', 'Turquesa Escuro — estados'],
    ['--brand-blue', '#3b82f6', 'Azul Tech — apoio / links'],
    ['--brand-violet', '#a78bfa', 'Violeta — projetos / módulos'],
    ['--brand-amber', '#f59e0b', 'Âmbar — alertas'],
    ['--brand-coral', '#ef476f', 'Coral — tags / destaque'],
    ['--slate-500', '#64748b', 'Cinza Técnico — texto secundário'],
    ['--brand-ice', '#f5f7fa', 'Gelo — superfícies'],
  ];

  it.each(sheet)('%s (%s) corresponde a %s', (token, hex) => {
    expect(rootValue(token)).toBe(hex);
  });

  it('o tom de hover do turquesa escuro é #066b64, que não consta da folha', () => {
    // A folha lista #087f76 como "Estados / Hover". O código usa #066b64 para o hover do destaque
    // no tema claro. Até o proprietário decidir, o valor fica fixado aqui para não mudar em silêncio.
    expect(rootValue('--brand-teal-hover')).toBe('#066b64');
  });
});

describe('logótipo e ícones usam as cores da marca', () => {
  it('o ícone da aplicação usa o azul profundo e o turquesa', () => {
    const svg = brandSvg('hg-app-icon.svg');
    expect(svg).toContain('#121c30');
    expect(svg).toContain('#16b8a6');
  });

  it('o símbolo usa o turquesa', () => {
    expect(brandSvg('hg-symbol.svg')).toContain('#16b8a6');
  });
});
