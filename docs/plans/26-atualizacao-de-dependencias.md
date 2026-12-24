# Atualização de dependências: estado e plano

**Estado:** medido a 23/12/2026 sobre a `main`, com `pnpm outdated -r` e `pnpm audit`.
Cumpre a issue [#100](https://github.com/guiazca/home-erp/issues/100) (backlog de manutenção):
uma dependência ou grupo compatível por vez, sem atualizar tudo de uma vez.

---

## 1. Segurança

- `pnpm audit --prod`: **sem vulnerabilidades conhecidas**.
- `pnpm audit` (com desenvolvimento): **sem vulnerabilidades conhecidas**.

Isto é o que a ferramenta conhece hoje. Não é uma garantia de segurança absoluta. O audit só
vê as bases de dados de vulnerabilidades que o npm publica.

## 2. Desatualizadas, por tipo de salto

Dependências com versão mais recente fora do intervalo declarado (`pnpm outdated`).

### Patch e minor compatíveis (candidatas a este ciclo)

| Pacote                                                        | Atual  | Última | Onde             | Avaliação                                                       |
| ------------------------------------------------------------- | ------ | ------ | ---------------- | --------------------------------------------------------------- |
| `storybook`, `@storybook/react-vite`, `@storybook/addon-docs` | 11.0.7 | 11.1.0 | `apps/web` (dev) | Ferramenta de desenvolvimento. Mesma família, sobe em conjunto. |

### Minor em versões 0.x (risco de quebra, exige leitura das notas)

| Pacote            | Atual  | Última | Onde       | Avaliação                                                                                                                                |
| ----------------- | ------ | ------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `argon2`          | 0.41.1 | 0.45.3 | `apps/api` | Faz o hash das palavras-passe e tem binário nativo. **Não se atualiza sem ler as notas de versão e testar o login real.** Plano próprio. |
| `class-validator` | 0.14.4 | 0.15.1 | `apps/api` | Valida os DTO. Pode mudar comportamento de validação. Plano próprio, com testes de contrato da API.                                      |

### Major (cada uma é um plano próprio)

| Pacote                                                                                  | Atual      | Última         | Nota                                                                                                   |
| --------------------------------------------------------------------------------------- | ---------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| `@nestjs/*` (common, core, platform-express, config, swagger, testing, cli, schematics) | 11.x / 4.x | 12.x           | Framework da API. Maior risco.                                                                         |
| `prisma`, `@prisma/client`                                                              | 6.19.3     | 7.10.1 / 8.0.1 | Muda o ORM e o gerador. Afeta migrações e o pré-voo de arranque. Exige ensaio de migração e de backup. |
| `typescript`                                                                            | 5.9.3      | 7.1.2          | Major do compilador em toda a base.                                                                    |
| `vitest`, `@vitest/coverage-v8`                                                         | 4.1.12     | 5.1.2          | Testes de todos os pacotes.                                                                            |
| `eslint`, `@eslint/js`, `eslint-plugin-react-hooks`                                     | 9.x / 5.x  | 10.x / 7.x     | Regras de fronteira dependem do ESLint.                                                                |
| `@types/node`                                                                           | 22.20.8    | 26.6.12        | Só tipos, mas afeta todos os pacotes.                                                                  |
| `vite-tsconfig-paths`                                                                   | 5.1.4      | 6.1.1          | Só API. Ligado aos testes.                                                                             |
| `@nestjs/cli` (dev)                                                                     | 11.0.24    | 12.1.0         | Acompanha o framework.                                                                                 |

## 3. Ordem proposta

1. **Storybook 11.0.7 → 11.1.0** (este ciclo). Três pacotes, dev-only, sem alteração de código.
2. `class-validator` e `argon2`, um PR cada, com leitura de notas e testes de contrato e de login.
3. `vitest` 5 e `@vitest/coverage-v8` 5, um PR (só testes).
4. `eslint` 10 e plugins, um PR, com revisão das regras de fronteira.
5. `typescript` 7, um PR, depois de ver a lista de erros de tipo.
6. `@types/node` alinhado com o runtime Node 24 LTS, um PR.
7. Framework NestJS 12, um PR próprio, com ensaio de integração completo.
8. Prisma 7 ou 8, um PR próprio, com ensaio de migração, backup e restauro. **Só com aprovação do proprietário.**

Cada passo que mexe em runtime (2, 7, 8) exige revisão e autorização antes de merge.

## 4. Regras de execução

- Uma dependência ou grupo compatível por PR. Nada de `pnpm update` global.
- `pnpm install --frozen-lockfile` depois de cada alteração, para confirmar que o lockfile é reproduzível.
- Antes do PR: lint, typecheck, testes unitários e de integração de cada pacote afetado, e `pnpm build`.
- Registar versões antes e depois, motivo, vulnerabilidades restantes e plano de reversão no corpo do PR.
- Nenhuma dependência nova sem aprovação (AGENTS.md). Atualizar não é o mesmo que adicionar.

## 5. O que fica por decidir

- Autorização para os passos 2 a 8. Os passos 2 e 7 e 8 mudam o comportamento da API.
- Se a versão do Node do CI (24 LTS) fica como está para o passo 6.
