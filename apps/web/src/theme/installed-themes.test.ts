// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkTheme, primitivesDefined } from './themeContract';

const styles = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const defined = primitivesDefined(styles);
// Um tema pode ser parcial: o que não define herda o tema central. Em runtime, o seletor avisa o que falta.
const required = new Set<string>();

const DIRS = ['../../../../deploy/themes-examples', '../../../../deploy/themes'].map((d) => fileURLToPath(new URL(d, import.meta.url)));
const FILES = DIRS.flatMap((dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.css'))
        .map((f) => join(dir, f))
    : [],
);

describe('contrato dos temas instalados', () => {
  it.each(FILES)('%s cumpre o contrato', (file) => {
    const id = file.split('/').pop()!.slice(0, -4);
    expect(checkTheme(id, readFileSync(file, 'utf8'), required, defined)).toEqual([]);
  });
});

describe('o próprio contrato apanha defeitos (fixtures)', () => {
  const full = [...defined].map((name) => `${name}: #112233;`).join('\n');
  const wrap = (body: string, id = 'exemplo') => `:root[data-theme='${id}'] {\n${body}\n}`;

  it('aceita um tema completo e válido', () => {
    expect(checkTheme('exemplo', wrap(full), required, defined)).toEqual([]);
  });
  it('o contrato exige completude quando recebe a lista (lógica reutilizável)', () => {
    expect(checkTheme('exemplo', wrap('--brand-ice: #ffffff;'), new Set(['--brand-ice', '--brand-navy']), defined).join(' ')).toMatch(
      /faltam primitivos.*--brand-navy/,
    );
  });
  it('aceita um tema parcial (o resto herda do central)', () => {
    expect(checkTheme('exemplo', wrap('--brand-ice: #ffffff;'), required, defined)).toEqual([]);
  });
  it('apanha uma gralha num nome', () => {
    expect(checkTheme('exemplo', wrap(full + '\n--brand-tael: #000000;'), required, defined).join(' ')).toMatch(/--brand-tael.*não existe/);
  });
  it('apanha um valor que não é hex', () => {
    expect(checkTheme('exemplo', wrap(full.replace('#112233', 'red')), required, defined).join(' ')).toMatch(/não é hex/);
  });
  it('apanha regras fora do bloco (media, outros seletores)', () => {
    expect(checkTheme('exemplo', wrap(full) + '\n.card { color: red; }', required, defined).join(' ')).toMatch(/fora do bloco/);
  });
  it('apanha um bloco com o id errado', () => {
    expect(checkTheme('exemplo', wrap(full, 'outro'), required, defined).join(' ')).toMatch(/falta o bloco/);
  });
  it('apanha uma variável declarada duas vezes no mesmo tema', () => {
    expect(checkTheme('exemplo', wrap(full + '\n--brand-ice: #000000;'), required, defined).join(' ')).toMatch(
      /--brand-ice: definido 2 vezes/,
    );
  });
  it('apanha uma variável que não é primitiva', () => {
    expect(checkTheme('exemplo', wrap(full + '\n--color-bg: #000000;'), required, defined).join(' ')).toMatch(/só primitivos/);
  });
});
