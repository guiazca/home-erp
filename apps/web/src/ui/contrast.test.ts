import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** WCAG 2.1 contrast of the token pairs the interface really combines, in both themes. */
const css = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');

function declarations(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const blockAfter = (marker: string) => {
  const start = css.indexOf('{', css.indexOf(marker));
  return css.slice(start, css.indexOf('}', start));
};

/** Cada token tem uma definição; `light-dark(claro, escuro)` dá o valor de cada tema (ADR-0040). */
const rootTokens = declarations(blockAfter(':root {'));
const LIGHT_DARK = /^light-dark\((.+),\s*(.+)\)$/;
const light: Record<string, string> = {};
const dark: Record<string, string> = {};
for (const [name, value] of Object.entries(rootTokens)) {
  const pair = LIGHT_DARK.exec(value);
  light[name] = pair ? pair[1]!.trim() : value;
  dark[name] = pair ? pair[2]!.trim() : value;
}

function resolve(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  if (!value) throw new Error(`token sem valor: ${name}`);
  const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
  return ref ? resolve(tokens, ref[1]!) : value;
}
function luminance(hex: string): number {
  const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
export function ratio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
}

const TEXT_PAIRS: Array<[foreground: string, background: string]> = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-sunken'],
  ['text-muted', 'bg'],
  ['text-muted', 'surface'],
  ['text-muted', 'surface-sunken'],
  ['accent', 'surface'],
  ['accent', 'bg'],
  ['accent', 'accent-subtle'],
  ['text-inverse', 'accent'],
  ['text-inverse', 'accent-hover'],
  ['text-inverse', 'negative'],
  ['positive', 'surface'],
  ['positive', 'positive-subtle'],
  ['negative', 'surface'],
  ['negative', 'negative-subtle'],
  ['warning', 'warning-subtle'],
  ['info', 'info-subtle'],
];

describe.each([
  ['claro', light],
  ['escuro', dark],
] as const)('contrast, tema %s', (_theme, tokens) => {
  it.each(TEXT_PAIRS)('%s sobre %s ≥ 4.5:1', (fg, bg) => {
    const value = ratio(resolve(tokens, `--color-${fg}`), resolve(tokens, `--color-${bg}`));
    expect(value).toBeGreaterThanOrEqual(4.5);
  });
});

/** WCAG 1.4.11: the border of a field is a control boundary, so it needs 3:1 against its surface (UI-012). */
const BOUNDARY_PAIRS: Array<[foreground: string, background: string]> = [
  ['field-border', 'surface'],
  // Focus ring (WCAG 1.4.11): the accent outline must stand out on the surfaces it sits on.
  ['accent', 'surface'],
  ['accent', 'bg'],
];
describe.each([
  ['claro', light],
  ['escuro', dark],
] as const)('contorno dos campos, tema %s', (_theme, tokens) => {
  it.each(BOUNDARY_PAIRS)('%s sobre %s ≥ 3:1', (fg, bg) => {
    const value = ratio(resolve(tokens, `--color-${fg}`), resolve(tokens, `--color-${bg}`));
    expect(value).toBeGreaterThanOrEqual(3);
  });
});

/** ADR-0042: every named theme must pass the same pairs in both modes. Themes override primitives only. */
// Temas da instalação (ADR-0042): exemplos no repositório e, se existirem, os da instalação.
const THEME_DIRS = ['../../../../deploy/themes-examples', '../../../../deploy/themes'].map((d) =>
  fileURLToPath(new URL(d, import.meta.url)),
);
const THEME_BLOCKS = THEME_DIRS.flatMap((dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.css'))
        .map((f) => {
          const id = f.slice(0, -4);
          const m = new RegExp(`:root\\[data-theme='${id}'\\]\\s*\\{([^}]*)\\}`).exec(readFileSync(join(dir, f), 'utf8'));
          if (!m) throw new Error(`${f}: tem de definir :root[data-theme='${id}']`);
          return [id, m[1]!] as const;
        })
    : [],
);
function splitModes(raw: Record<string, string>) {
  const l: Record<string, string> = {};
  const d: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    const pair = LIGHT_DARK.exec(value);
    l[name] = pair ? pair[1]!.trim() : value;
    d[name] = pair ? pair[2]!.trim() : value;
  }
  return { light: l, dark: d };
}
describe.each(THEME_BLOCKS.map(([id, body]) => [id, declarations(body)] as const))('tema %s', (_id, overrides) => {
  const { light: tl, dark: td } = splitModes({ ...rootTokens, ...overrides });
  describe.each([
    ['claro', tl],
    ['escuro', td],
  ] as const)('modo %s', (_mode, tokens) => {
    it.each(TEXT_PAIRS)('%s sobre %s ≥ 4.5:1', (fg, bg) => {
      expect(ratio(resolve(tokens, `--color-${fg}`), resolve(tokens, `--color-${bg}`))).toBeGreaterThanOrEqual(4.5);
    });
    it.each(BOUNDARY_PAIRS)('%s sobre %s ≥ 3:1', (fg, bg) => {
      expect(ratio(resolve(tokens, `--color-${fg}`), resolve(tokens, `--color-${bg}`))).toBeGreaterThanOrEqual(3);
    });
  });
});

/** One definition per token: a second block would be able to drift from the first (ADR-0040). */
describe('tokens', () => {
  it('não há tema escuro por media query nem bloco duplicado', () => {
    expect(css).not.toMatch(/prefers-color-scheme/);
    expect(css).not.toMatch(/:root:not\(\[data-theme='light'\]\)/);
  });
  it('--color-surface-raised foi removido (sem uso)', () => {
    expect(css).not.toMatch(/--color-surface-raised/);
  });
});

/** Archived rows are dimmed by colour, not by opacity: opacity drops the text below 4.5:1 (UI-016). */
describe('arquivados', () => {
  it.each(['.row--archived td:not(:first-child)', '.card--archived h2 + span', '.card--archived .grid'])(
    '%s não reduz a opacidade do texto',
    (selector) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rule = new RegExp(`${escaped}[^{]*\\{([^}]*)\\}`).exec(css);
      expect(rule).not.toBeNull();
      const block = rule![1]!;
      expect(block).not.toMatch(/opacity/);
      expect(block).toMatch(/color:\s*var\(--color-text-muted\)/);
    },
  );
});

describe('styles.css uses only defined tokens and no fallback values (WEB-14-07, rule 16)', () => {
  it('has no var() with a fallback value', () => {
    expect(css).not.toMatch(/var\(--[a-z0-9-]+\s*,/);
  });

  it('uses only tokens that :root defines', () => {
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!);
    const undefinedTokens = [...new Set(used)].filter((name) => !(name in rootTokens));
    expect(undefinedTokens).toEqual([]);
  });
});
