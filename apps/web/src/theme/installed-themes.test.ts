// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkTheme, primitivesDefined, primitivesRequired } from './themeContract';

const styles = readFileSync(fileURLToPath(new URL('../styles.css', import.meta.url)), 'utf8');
const defined = primitivesDefined(styles);
// Todo o tema instalado tem de definir os primitivos que a camada semântica usa (decisão do dono, 26/12).
const required = primitivesRequired(styles);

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
  it('recusa um tema parcial e lista o que falta', () => {
    expect(checkTheme('exemplo', wrap('--brand-ice: #ffffff;'), required, defined).join(' ')).toMatch(/faltam primitivos/);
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
