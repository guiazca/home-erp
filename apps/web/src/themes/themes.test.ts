import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NAMED_THEMES, RESERVED_THEME_IDS } from './registry';

const themesCss = readFileSync(fileURLToPath(new URL('../themes.css', import.meta.url)), 'utf8');
const blocks = [...themesCss.matchAll(/:root\[data-theme='([a-z0-9-]+)'\]\s*\{([^}]*)\}/g)];
const declaredIds = blocks.map((m) => m[1]!);
const registeredIds = NAMED_THEMES.map((t) => t.id);

describe('registo de temas (ADR-0042)', () => {
  it('cada tema registado tem bloco em themes.css, e cada bloco está registado', () => {
    expect([...declaredIds].sort()).toEqual([...registeredIds].sort());
  });

  it('nenhum id usa um valor reservado', () => {
    for (const id of registeredIds) expect(RESERVED_THEME_IDS).not.toContain(id);
  });

  it.each(blocks.map((m) => [m[1]!, m[2]!] as const))('o tema %s sobrepõe apenas primitivos', (_id, body) => {
    const names = [...body.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^--(brand|slate)-/);
  });
});
