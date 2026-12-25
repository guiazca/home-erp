// Testes do scanner de texto fixo (issue #450, fase 1). Correm com `node --test scripts/i18n/`.
// Não ligam ao CI: a fase 2 é que o faz, quando o scan der zero.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { AREAS, REPO_ROOT, isExcludedFile, literalsOf, looksPortuguese, rawFindings, scan } from './check-hardcoded-text.mjs';

const roots = [];
/** Cria uma árvore temporária com ficheiros {caminho: conteúdo}; apagada no fim. */
function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'hardcoded-text-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

describe('texto em português', () => {
  test('acentos e palavras funcionais contam como português', () => {
    assert.equal(looksPortuguese('Erro ao guardar'), true);
    assert.equal(looksPortuguese('Conta sem nome'), true);
    assert.equal(looksPortuguese('Ação concluída'), true);
  });

  test('texto em inglês não conta', () => {
    assert.equal(looksPortuguese('Save failed'), false);
    assert.equal(looksPortuguese('account-id'), false);
  });

  // Buraco da fase 1 (#450): sem acento e sem palavra da lista, o título de variação
  // de valor em recurring.service.ts (#463) passou sem achado.
  test('português sem acento e sem palavra da lista também conta', () => {
    assert.equal(looksPortuguese('valor acima do esperado'), true);
    assert.equal(looksPortuguese('valor abaixo do esperado'), true);
    assert.equal(looksPortuguese('pagamento dos encargos'), true);
  });

  test('«do» em inglês não conta como português', () => {
    assert.equal(looksPortuguese('Nothing to do here'), false);
    assert.equal(looksPortuguese('Failed to do it'), false);
  });

  test('frases inglesas com artigos e preposições não contam', () => {
    assert.equal(looksPortuguese('Value above the expected amount'), false);
    assert.equal(looksPortuguese('Save the changes to disk'), false);
  });

  test('classes CSS de código não contam', () => {
    assert.equal(looksPortuguese('num'), false);
    assert.equal(looksPortuguese('num small'), false);
    assert.equal(looksPortuguese('b-num'), false);
  });
});

describe('literais no código', () => {
  test('apanha uma string sintética em português', () => {
    const found = literalsOf('a.ts', 'export const msg = "Conta não encontrada";\n');
    assert.deepEqual(
      found.map((f) => f.text),
      ['Conta não encontrada'],
    );
    assert.equal(found[0].line, 1);
  });

  test('apanha texto JSX e partes de modelo com português', () => {
    const jsx = 'export const A = () => <p>Guardar alterações</p>;\n';
    assert.ok(literalsOf('a.tsx', jsx).some((f) => f.text === 'Guardar alterações'));

    const tpl = 'export const b = (n: number) => `Foram ${n} linhas`;\n';
    assert.ok(literalsOf('b.ts', tpl).some((f) => looksPortuguese(f.text)));
  });

  test('ignora comentários e identificadores', () => {
    const src = '// Texto não é código\n/* para uma nota */\nconst naoPara = 1;\n';
    const portuguese = literalsOf('c.ts', src).filter((f) => looksPortuguese(f.text));
    assert.deepEqual(portuguese, []);
  });

  test('ignora nomes de módulo em import, export e require', () => {
    const src = "import x from './não-existe';\nexport * from './pagina-inválida';\nconst y = require('ação');\n";
    assert.deepEqual(
      literalsOf('d.ts', src).filter((f) => looksPortuguese(f.text)),
      [],
    );
  });
});

describe('ficheiros excluídos', () => {
  test('testes, histórias, declarações e suportes de teste ficam de fora', () => {
    for (const name of ['a.spec.ts', 'a.test.tsx', 'a.itest.ts', 'a.stories.tsx', 'a.d.ts', 'test-setup.ts', 'test-utils.tsx']) {
      assert.equal(isExcludedFile(name), true, name);
    }
    assert.equal(isExcludedFile('a.ts'), false);
    assert.equal(isExcludedFile('a.tsx'), false);
  });
});

describe('scan com exceções', () => {
  const src = 'export const m = "Conta não encontrada";\n';

  test('apanha o texto num ficheiro sintético e ignora o ficheiro de teste', () => {
    const root = fixture({
      'apps/api/src/a.ts': src,
      'apps/api/src/a.spec.ts': src,
    });
    const raw = rawFindings({ area: 'api', root });
    assert.deepEqual(raw, [{ file: 'apps/api/src/a.ts', line: 1, text: 'Conta não encontrada' }]);
  });

  test('uma exceção com o mesmo ficheiro, linha e texto retira o achado', () => {
    const root = fixture({ 'apps/api/src/a.ts': src });
    const exceptions = [{ file: 'apps/api/src/a.ts', line: 1, text: 'Conta não encontrada', reason: 'teste' }];
    const result = scan({ area: 'api', root, exceptions });
    assert.equal(result.findings.length, 0);
    assert.equal(result.stale.length, 0);
  });

  test('sem exceção, o achado fica', () => {
    const root = fixture({ 'apps/api/src/a.ts': src });
    const result = scan({ area: 'api', root, exceptions: [] });
    assert.equal(result.findings.length, 1);
  });

  test('uma exceção cuja linha mudou fica marcada como obsoleta', () => {
    const root = fixture({ 'apps/api/src/a.ts': src });
    const exceptions = [{ file: 'apps/api/src/a.ts', line: 7, text: 'Conta não encontrada', reason: 'teste' }];
    const result = scan({ area: 'api', root, exceptions });
    assert.equal(result.findings.length, 1);
    assert.equal(result.stale.length, 1);
  });

  test('uma exceção de outra área não conta como obsoleta nesta área', () => {
    const root = fixture({ 'apps/api/src/a.ts': src });
    const exceptions = [{ file: 'apps/web/src/b.tsx', line: 1, text: 'Conta não encontrada', reason: 'teste' }];
    const result = scan({ area: 'api', root, exceptions });
    assert.equal(result.stale.length, 0);
  });
});

describe('código real do repositório', () => {
  // Não se exige zero achados (isso é a fase 2). Exige-se que nenhuma exceção
  // tenha ficado sem código correspondente: uma exceção obsoleta é erro de manutenção.
  for (const area of Object.keys(AREAS)) {
    test(`exceções de ${area} casam com código real`, () => {
      const result = scan({ area, root: REPO_ROOT });
      assert.deepEqual(
        result.stale.map((e) => `${e.file}:${e.line} ${JSON.stringify(e.text)}`),
        [],
      );
    });
  }
});

test('the script runs when called through a symbolic link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-link-'));
  try {
    const link = join(dir, 'check.mjs');
    symlinkSync(join(REPO_ROOT, 'scripts/i18n/check-hardcoded-text.mjs'), link);
    const r = spawnSync(process.execPath, [link, 'api', '--por-ecra'], { encoding: 'utf8' });
    assert.match(r.stdout, /total em api/, 'the scan ran');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
