import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

/**
 * O esbuild (usado pelo Vitest) não emite `emitDecoratorMetadata`, e sem ele o Nest
 * não consegue injetar as dependências do AppModule nos testes HTTP. Este plugin
 * transpila só o código da API com o próprio `typescript` do repositório (sem
 * dependência nova), com opções fixas neste ficheiro que espelham o `tsconfig.json`
 * (não as lê dele: se o tsconfig mudar, atualizar aqui). Os helpers vêm de
 * `test/integration/decorator-helpers.setup.ts`, para não contarem na cobertura de produção.
 * Aplica-se só a este projeto.
 */
export function decoratorMetadata(): Plugin {
  return {
    name: 'api-decorator-metadata',
    enforce: 'pre',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!/\.ts$/.test(file) || file.includes('/node_modules/')) return null;
      if (!file.includes('/src/') && !file.includes('/test/')) return null;
      const out = ts.transpileModule(code, {
        fileName: file,
        compilerOptions: {
          target: ts.ScriptTarget.ES2023,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          sourceMap: true,
          esModuleInterop: true,
          noEmitHelpers: true,
        },
      });
      // O mapa do tsc aponta `sources` para o nome do ficheiro de saída: a cobertura
      // precisa do ficheiro de origem, com o seu conteúdo.
      const map = out.sourceMapText ? (JSON.parse(out.sourceMapText) as Record<string, unknown>) : null;
      if (map) {
        map.sources = [file];
        map.sourcesContent = [code];
      }
      return { code: out.outputText, map };
    },
  };
}
