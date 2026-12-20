# Auditoria de dependências — 19/12/2026

**Issue:** [#100](https://github.com/guiazca/home-erp/issues/100). **Base:** `origin/main` em `1f8ea1d` (release 1.1.0).
**Âmbito:** só leitura. Nenhum manifest nem lockfile foi alterado. Atualizar exige aprovação, ver a secção «Plano».

## Resultado em resumo

- **Vulnerabilidades conhecidas (`pnpm audit`):** 0 em dependências de produção, 0 no total.
- **Desatualizadas (`pnpm outdated -r`):** 25 pacotes. **Nenhuma** atualização cabe no intervalo já declarado: todas são *major* ou saltos de versão `0.x`.
- **Conclusão:** não há correção de segurança urgente conhecida nas dependências npm. O risco está em atrasos de *major*, que são alterações estruturais.

Limite: `pnpm audit` cobre só pacotes npm, e uma base de dados de vulnerabilidades não prova ausência de risco. Não se declara segurança absoluta com base nisto.

## Verificações executadas

| Comando | Resultado |
| --- | --- |
| `pnpm install --frozen-lockfile` | OK (sem alterações ao lockfile) |
| `pnpm audit --prod` | 0 vulnerabilidades |
| `pnpm audit` | 0 vulnerabilidades |
| `pnpm outdated -r --format json` | 25 pacotes; 0 com atualização dentro do intervalo atual |

## Desatualizadas, por risco

Versão atual → última disponível. Quem depende: workspace.

**Estruturais (framework, ORM, runtime, linguagem). Exigem aprovação explícita do proprietário, conforme AGENTS.md.**

| Pacote | Atual → última | Quem usa | Nota |
| --- | --- | --- | --- |
| `@nestjs/*` (common, core, platform-express, testing, swagger, schematics, cli) | 11.x → 12.x | API | Framework. `@nestjs/config` 4.0.4 → 12.1.1 |
| `prisma`, `@prisma/client` | 6.19.3 → 7.10.1 (a `prisma` CLI indica 8.0.0-rc.45, pré-lançamento, não usar) | API | ORM. O seed passa para `prisma.config.ts` na branch `chore/prisma-config-logs-ci` (#108), ainda não integrada; reduz o trabalho desta migração |
| `typescript` | 5.9.3 → 7.1.2 | todos | Compilador. Major grande |

**Ferramentas de desenvolvimento e de teste. Risco médio.**

| Pacote | Atual → última | Nota |
| --- | --- | --- |
| `vitest`, `@vitest/coverage-v8` | 4.1.12 → 5.1.2 | Toda a suíte passa por aqui |
| `vite`, `@vitejs/plugin-react`, `vite-tsconfig-paths` | 6.4.6 → 8.4.4; 4.7.0 → 6.3.1; 5.1.4 → 6.1.1 | Web e testes da API |
| `eslint`, `@eslint/js` | 9.39.5 → 10.17.0 / 10.0.1 | Pode remover o aviso `punycode` (DEP0040) dos logs de CI; não verificado, depende de o ESLint deixar de usar `ajv@6` |
| `eslint-plugin-react-hooks`, `globals` | 5.2.0 → 7.1.1; 15.15.0 → 17.15.0 | Regras de lint |
| `@types/node` | 22.20.8 → 26.6.12 | **Não subir acima do runtime.** O Docker usa `node:22-bookworm-slim` e `engines` é `>=22` |
| `@types/supertest` | 6.0.3 → 7.2.1 | Baixo |

**Produção ou runtime sensível. Risco a analisar com cuidado.**

| Pacote | Atual → última | Nota |
| --- | --- | --- |
| `argon2` | 0.41.1 → 0.45.3 | Hash de palavras-passe. Mudança `0.x`. Exige confirmar que os hashes existentes continuam a verificar antes de qualquer atualização |
| `uuid` | 11.1.1 → 14.0.3 | Identificadores. Confirmar o uso antes |
| `class-validator` | 0.14.4 → 0.15.1 | Validação de entrada |

## O que não foi verificado

- **Changelogs oficiais e notas de compatibilidade** de cada *major*: não foram lidos nesta sessão. O issue pede esta leitura antes de cada grupo.
- **Compatibilidade de runtime** e de *peer dependencies* para as versões alvo: não testada.
- **Imagens base Docker** (`node:22-bookworm-slim`, `postgres:17-alpine`, `postgres:17-bookworm`, `nginxinc/nginx-unprivileged:1.28-bookworm`): não se consultou se há versões mais recentes. `pnpm audit` não as cobre.
- **Versões das GitHub Actions:** todas estão fixadas por SHA, o que é positivo. Não se verificou se há versões mais recentes.
- **Exploitabilidade:** nenhum alerta foi analisado porque não há alertas. A análise de exploitabilidade do issue fica sem objeto nesta data.

## Plano proposto (a aprovar)

Um grupo por PR, cada um com lint, typecheck, build, testes unitários e integração PostgreSQL, e reversão por um só commit:

1. **Tooling de teste sem alteração de runtime:** `@types/supertest`, `globals`, `@types/*` compatíveis com Node 22. Risco baixo.
2. **Tooling de build e teste:** `vitest`/`@vitest/coverage-v8`, `vite` e plugins. Risco médio. Requer a leitura dos changelogs.
3. **ESLint 10** e plugins. Risco médio. Pode remover o aviso `punycode` dos logs de CI (não verificado).
4. **`argon2`, `uuid`, `class-validator`:** um por PR. `argon2` só com teste de compatibilidade dos hashes existentes.
5. **Estruturais, cada um com aprovação própria:** NestJS 12, Prisma 7, TypeScript 7. Não se fazem em conjunto. Prisma 8 só depois de sair de pré-lançamento.

Ordem: 1 → 2 → 3 → 4 → 5. Após cada PR, executar o CI completo antes do seguinte.

## Relação com outros trabalhos

- Os avisos `punycode` (DEP0040, via ESLint) e `url.parse` (DEP0169, via Storybook) vêm de dependências de desenvolvimento, não do código do projeto. Identificados nos logs do CI da `main` (issue #108).
- Não se atualizou nada nesta sessão. A issue pede autorização do proprietário por grupo.
