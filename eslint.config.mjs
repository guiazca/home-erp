// @ts-check
import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import globals from 'globals';

/**
 * Lint do Home ERP.
 *
 * Poucas regras, todas com uma razão. Não estão aqui centenas de regras
 * opinativas — o objetivo é apanhar defeitos reais, não gerar ruído que se
 * aprende a silenciar.
 *
 * As regras de fronteira entre módulos são a razão principal deste ficheiro
 * existir: sem elas, as fronteiras do monólito modular dependem apenas de
 * disciplina humana e acabam violadas.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/*.js',
      '**/*.mjs',
      'scripts/**',
      '**/vite.config.ts',
      // Configuração do Storybook: fora do tsconfig do projeto, verificada pelo build-storybook.
      'apps/web/.storybook/**',
      '**/vitest.config.ts',
      '**/vitest.integration.config.ts',
      '**/vitest.combined.config.ts',
      // Ferramenta de transpilação dos testes de integração, importada pelo vitest.integration.config.ts;
      // fica fora do projeto do ESLint como os outros ficheiros vitest.*.
      '**/vitest.decorator-transform.ts',
      // Testes de integração (PostgreSQL real): verificados por `pnpm typecheck`.
      'apps/api/test/**',
      // O seed é verificado por `pnpm typecheck` com tsconfig.typecheck.json.
      // Deixá-lo cair no projeto por omissão do ESLint seria pior do que não o
      // analisar: esse projeto não herda `noUncheckedIndexedAccess`, e o --fix
      // chegou a remover uma asserção que o compilador real exige.
      'apps/api/prisma/seed.ts',
      'apps/api/prisma/migrations/**',
      // Configuração do Prisma: fora do tsconfig do projeto; verificada por `pnpm typecheck`
      // com tsconfig.typecheck.json.
      'apps/api/prisma.config.ts',
    ],
  },

  eslint.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // --- Defeitos reais ---------------------------------------------------

      // Promise esquecida é a fonte silenciosa de erros por apanhar num
      // backend com transações de base de dados.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/require-await': 'error',

      // `any` derrota o motivo de existir TypeScript num sistema financeiro.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'warn',
      '@typescript-eslint/no-unsafe-member-access': 'warn',
      '@typescript-eslint/no-unsafe-call': 'warn',

      // Silenciar o compilador exige justificação escrita.
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': 'allow-with-description', 'ts-ignore': true }],

      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],

      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-unreachable': 'error',
      'no-constant-condition': 'error',

      // --- Regras próprias do domínio financeiro ---------------------------

      // `parseFloat` e `Number()` sobre valores monetários reintroduzem o erro
      // de ponto flutuante que o ADR-0013 existe para eliminar.
      'no-restricted-globals': [
        'error',
        {
          name: 'parseFloat',
          message: 'parseFloat não entra em cálculo monetário. Usar toDecimal de shared/money. Ver ADR-0013.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'round',
          message: 'Math.round não arredonda dinheiro corretamente. Usar roundToCurrency de shared/money.',
        },
      ],
    },
  },

  // --- Backend --------------------------------------------------------------
  // Fronteiras entre partes da API (ADR-0052, ponto 5). A regra antiga
  // (`../*/*/*`) deixou de fazer sentido com módulos em modules/<aplicação>/.
  // Dentro de uma aplicação os módulos podem importar-se entre si.
  {
    files: ['apps/api/src/platform/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/modules/**'],
              message: 'A plataforma não depende de aplicações. Ver ADR-0052, ponto 5.',
            },
          ],
        },
      ],
    },
  },

  // O domínio não conhece o ORM. A infraestrutura implementa portas do
  // domínio, nunca o inverso.
  {
    files: ['apps/api/src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@prisma/client',
              message: 'shared/ é código de domínio e não pode depender do Prisma. Ver ADR-0005.',
            },
          ],
          patterns: [
            {
              group: ['**/platform/**', '**/modules/**'],
              message: 'shared/ não depende de plataforma nem de aplicações. Ver ADR-0052, ponto 5.',
            },
          ],
        },
      ],
    },
  },

  // --- Frontend -------------------------------------------------------------
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,

      // Acessibilidade (ADR-0039): conjunto reduzido, só regras que o código atual cumpre.
      // Não se ativa o preset completo: cada regra nova entra com a sua razão e com o código que a cumpre.
      'jsx-a11y/alt-text': 'error',
      'jsx-a11y/anchor-has-content': 'error',
      'jsx-a11y/anchor-is-valid': 'error',
      'jsx-a11y/aria-props': 'error',
      'jsx-a11y/aria-proptypes': 'error',
      'jsx-a11y/aria-role': 'error',
      'jsx-a11y/aria-unsupported-elements': 'error',
      'jsx-a11y/heading-has-content': 'error',
      'jsx-a11y/html-has-lang': 'error',
      'jsx-a11y/iframe-has-title': 'error',
      'jsx-a11y/img-redundant-alt': 'error',
      'jsx-a11y/no-redundant-roles': 'error',
      'jsx-a11y/role-has-required-aria-props': 'error',
      'jsx-a11y/role-supports-aria-props': 'error',
      'jsx-a11y/tabindex-no-positive': 'error',

      // Montantes e percentagens na interface são texto decimal (lib/format.ts). Number() e
      // toFixed() não entram aqui; cada exceção fica numa linha com eslint-disable-next-line e motivo.
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='Number']",
          message:
            'Number() não entra na interface: use signOf, formatQuantity ou formatPercent de lib/format.ts. Exceção explícita só com eslint-disable-next-line e motivo.',
        },
        {
          selector: "CallExpression[callee.property.name='toFixed']",
          message: 'toFixed() não formata na interface: use formatMoney, formatQuantity, formatPercent ou toFieldText. Ver lib/format.ts.',
        },
        // Uma chave escrita à mão deixa de ser invalidada quando a outra muda, sem erro de compilação (#620).
        {
          selector:
            "Property[key.name='queryKey'] > ArrayExpression, CallExpression[callee.property.name=/^(get|set)QueryData$/] > ArrayExpression:first-child, CallExpression[callee.name='usePagedHistory'] > ArrayExpression, CallExpression[callee.name='useInvalidate'] > ArrayExpression > ArrayExpression",
          message: 'As chaves do TanStack Query vivem em lib/query-keys.ts: use queryKeys.',
        },
      ],

      // Regras de negócio vivem no servidor. Ver invariante I2.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prisma/client', '**/apps/api/**'],
              message: 'O frontend fala com o backend pelo contrato da API, nunca importando o seu código. Ver ADR-0008.',
            },
          ],
        },
      ],
    },
  },

  // Fronteiras na interface (ADR-0052, ponto 9). As aplicações não se importam
  // entre si; o design system e os utilitários não conhecem aplicações.
  {
    files: ['apps/web/src/platform/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prisma/client', '**/apps/api/**', '**/modules/**'],
              message: 'A plataforma não depende de aplicações nem do código da API. Ver ADR-0052, ponto 9.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/ui/**/*.{ts,tsx}', 'apps/web/src/lib/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prisma/client', '**/apps/api/**', '**/modules/**', '**/platform/**'],
              message: 'ui/ e lib/ são partilhados: não importam aplicações nem a plataforma. Ver ADR-0052, ponto 9.',
            },
          ],
        },
      ],
    },
  },

  // Testes da interface podem ler valores do DOM com Number(); a regra é para o código que se mostra.
  {
    files: ['apps/web/src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },

  // Ficheiros fora de qualquer tsconfig do ESLint (a ferramenta à parte, que corre com
  // `node --test`, e o guarda do seed, verificado por `pnpm typecheck`): analisados
  // sem as regras que precisam de tipos.
  {
    files: ['apps/instagram-downloader/**/*.ts', 'apps/api/prisma/seed-safety.ts'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      parserOptions: { projectService: false },
      globals: { ...globals.node },
    },
  },

  // --- Testes e seed --------------------------------------------------------
  {
    files: ['**/*.spec.ts', '**/*.test.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      // Seeds e testes imprimem progresso deliberadamente.
      'no-console': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
    },
  },
);
