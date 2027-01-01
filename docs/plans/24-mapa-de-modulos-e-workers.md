# Mapa de módulos e workers paralelos

**Estado:** estrutura criada a 23/12/2026 e código existente movido para as pastas da
estrutura definitiva. Cada aplicação nova tem a sua pasta e um `README.md`. **Não há código de
funcionalidade, rotas, tabelas, textos nem testes novos.** As rotas financeiras passam a
`/api/v1/finance/…`; as da plataforma mantêm-se em `/api/v1/…`.

A estrutura segue o [ADR-0052](../decisions/ADR-0052-estrutura-multi-aplicacoes.md) (proposto):
organização definitiva, com uma chave por aplicação. Lê-o antes de escrever código.

Uma tarefa ou mandato por aplicação permite executar todas as suas entregas necessárias sem nova issue, ADR ou aprovação por etapa. O [backlog de ideias](23-ideias-backlog.md) é contexto histórico; seguem-se os limites do AGENTS.md.

---

## 1. Aplicações e responsáveis

Um worker por linha. Cada um trabalha na sua worktree e na sua branch.

| Aplicação                    | Chave             | Pastas do worker                                                                                                                            | Issue de origem                                                                                            | Depende de                                                                                                                                                                                                 |
| ---------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Central de e-mails           | `mail`            | `apps/api/src/modules/mail`, `apps/web/src/modules/mail`                                                                                    | [#4](https://github.com/guiazca/home-erp/issues/4)                                                         | Plataforma; registo de aplicações                                                                                                                                                                          |
| Downloader de vídeos         | `video-downloads` | `apps/api/src/modules/video-downloads`, `apps/web/src/modules/video-downloads`                                                              | [#25](https://github.com/guiazca/home-erp/issues/25)                                                       | Plataforma; fontes permitidas                                                                                                                                                              |
| Seguidor de preços           | `price-tracking`  | `apps/api/src/modules/price-tracking`, `apps/web/src/modules/price-tracking`                                                                | [#26](https://github.com/guiazca/home-erp/issues/26)                                                       | Plataforma; adaptadores por fonte                                                                                                                                                                            |
| Monitor de jogos e promoções | `game-deals`      | `apps/api/src/modules/game-deals`, `apps/web/src/modules/game-deals`                                                                        | [#34](https://github.com/guiazca/home-erp/issues/34)                                                       | Plataforma; reutilização quando útil                                                                                                                                               |
| Tarefas da família | `family-tasks` | `apps/api/src/modules/family-tasks`, `apps/web/src/modules/family-tasks` | — (pedido de 01/01/2027) | Plataforma; servidor MCP ([ADR-0065](../decisions/ADR-0065-tarefas-da-familia-por-ia.md)) |
| Perfil e seletor de módulos  | (plataforma)      | `apps/api/src/platform/app-registry`; perfil em `apps/api/src/platform/people` e `apps/web/src/platform/pages/ProfilePage.tsx` (já existem) | [#29](https://github.com/guiazca/home-erp/issues/29), [#30](https://github.com/guiazca/home-erp/issues/30) | Identidade, papéis ([ADR-0035](../decisions/ADR-0035-papeis-do-agregado.md))                                                                                                                               |
| Gestão de estado do frontend | —                 | nenhuma pasta                                                                                                                               | [#155](https://github.com/guiazca/home-erp/issues/155)                                                     | —                                                                                                                                                                                                          |
| MCP com ChatGPT              | —                 | `apps/mcp-server`, `apps/api/src/platform/oauth` (já existem)                                                                               | [#65](https://github.com/guiazca/home-erp/issues/65)                                                       | [ADR-0034](../decisions/ADR-0034-acesso-mcp-somente-leitura.md), [ADR-0038](../decisions/ADR-0038-escrita-mcp-por-permissao.md), [ADR-0051](../decisions/ADR-0051-mcp-remoto-oauth-para-clientes-de-ia.md) |

As issues de origem foram transferidas para o backlog de ideias. O worker pode avançar por pedido direto ou mandato vigente, sem nova issue obrigatória.

### Notas por linha

- **Central de e-mails.** Implementar conectores, OAuth e testes com contas fictícias ou mocks; ligar contas reais e ler e-mails só com autorização e consentimento do titular.
- **Downloader de vídeos.** Implementar o fluxo e adaptadores para conteúdo permitido; verificar direitos e termos aplicáveis às fontes concretas, sem contornar DRM ou controlos de acesso. Uma fonte indisponível não bloqueia o módulo.
- **Seguidor de preços e Monitor de jogos.** São duas aplicações. Se a segunda precisar do
  motor da primeira, decide-se nessa altura onde ele fica.
- **Perfil e seletor.** O perfil já existe. O seletor é plataforma e é a base da ativação de
  todas as outras aplicações; convém ser a primeira a ter código.
- **Gestão de estado.** Já decidida no [ADR-0044](../decisions/ADR-0044-gestao-de-estado-no-frontend.md):
  TanStack Query e estado local, sem Redux nem Zustand. Não há trabalho de preparação.
- **MCP com ChatGPT.** O MCP remoto com OAuth já está em `main` (PR #573, ADR-0051). Não se
  cria outro servidor. Ferramentas de uma aplicação nova levam o prefixo da chave.

---

## 2. Ficheiros partilhados

Regra geral: **uma linha por aplicação, no fim da lista, sem reordenar**. Atualizar a branch com a
`main` só se houver conflitos.

| Ficheiro                                                | Quem lhe toca                        | Regra                                                                      |
| ------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| `apps/api/src/app.module.ts`                            | todas as aplicações                  | Uma linha de importação e uma no array                                     |
| `apps/web/src/shell/registry.ts`                        | todas as aplicações                  | Ainda não existe: nasce no passo 3 da secção 4                             |
| `apps/web/src/App.tsx`                                  | só o worker do registo de aplicações | Passa a ler o registo. As aplicações não lhe tocam                         |
| `packages/i18n/src/index.ts`                            | todas as aplicações                  | Duas linhas: `<chave>.json` e `errors-<chave>.json`                        |
| `apps/api/prisma/schema.prisma`                         | aplicações com tabelas               | Só o nome do esquema na lista. Modelos vão para `<chave>.prisma`           |
| `apps/api/prisma/core.prisma`                           | aplicações com tabelas               | Ainda não existe: nasce no passo 1. Só a relação inversa em `Household`    |
| `apps/api/prisma/migrations/`                           | aplicações com tabelas               | Só aditivas, com a chave no nome. Nunca alterar uma já aplicada            |
| `apps/web/src/lib/api.ts`                               | ninguém                              | O cliente de cada aplicação fica na pasta dela                             |
| `apps/web/src/ui/`                                      | quem promover um componente          | Só componentes usados por duas aplicações, com história                    |
| `apps/mcp-server/src/tools.ts`                          | aplicações com ferramentas MCP       | Prefixo da chave; lista de permissões do ADR-0034                          |
| `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | worker responsável pelo PR           | Dependências necessárias justificadas no PR; limites do AGENTS.md                  |
| `.github/workflows/ci.yml`, `scripts/ci-scope.sh`       | worker responsável pelo PR           | Alterar quando necessário, sem enfraquecer os controlos de CI |
| `eslint.config.mjs`                                     | só o worker das fronteiras           | Passo 2 da secção 4                                                        |
| `docs/plans/00-roadmap.md`                              | cada worker                          | Só a linha da sua aplicação                                                |

---

## 3. Comandos

| Objetivo                         | Comando                                                         |
| -------------------------------- | --------------------------------------------------------------- |
| Instalar                         | `pnpm install`                                                  |
| Base de dados de desenvolvimento | `pnpm db:up`, `pnpm db:migrate`, `pnpm db:seed`                 |
| API: testes, tipos, lint         | `pnpm --filter @home-erp/api test`, `... typecheck`, `... lint` |
| API: integração (PostgreSQL)     | ver `apps/api/INTEGRATION_TESTS.md`                             |
| Web: testes, tipos, lint         | `pnpm --filter @home-erp/web test`, `... typecheck`, `... lint` |
| Web: Storybook                   | `pnpm --filter @home-erp/web storybook`                         |
| Web: E2E                         | `pnpm test:e2e`                                                 |
| MCP: testes                      | `pnpm --filter @home-erp/mcp-server test`                       |
| Tudo antes do PR                 | `pnpm check:quick`, depois `pnpm build`                         |

`pnpm lint` na raiz falhou nesta worktree a 23/12/2026 (1120 erros), com o lint por pacote
limpo. A causa não foi investigada. Usa o lint por pacote, que é o que o CI corre.

---

## 4. Ordem de execução

É a do [ADR-0052](../decisions/ADR-0052-estrutura-multi-aplicacoes.md), ponto 11. Um PR por passo.

| Passo | Trabalho                                                                                       | Quem                                                   |
| ----- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| 0     | Usar a estrutura atual e ajustar no PR quando necessário                                       | Worker responsável                                     |
| 1     | Dados: vários ficheiros e esquemas no Prisma, com prova nas migrations e nos ensaios de backup | Um worker, sozinho                                     |
| 2     | Fronteiras: regras de lint e lista de exceções                                                 | Um worker, sozinho                                     |
| 3     | Registo de aplicações: manifesto, ativação, guard, `shell/registry.ts`, seletor (#29)          | Um worker, sozinho                                     |
| 4     | Tarefas em segundo plano e credenciais                                                         | Quando a primeira aplicação precisar                   |
| 5     | Aplicações novas                                                                               | Em paralelo; integrar quando as dependências técnicas estiverem prontas                   |
| 6     | Financeiro e plataforma para a árvore definitiva                                               | Um movimento por PR, numa janela com poucos PR abertos |

Hoje, a regra de lint da API bloqueia importações legítimas a partir de `modules/` (por exemplo
`../../shared/money`). Corrigir a limitação quando necessária, sem bloquear o restante desenvolvimento.

---

## 5. Decisões durante o desenvolvimento

Os workers resolvem as dependências técnicas e detalhes reversíveis dentro do mandato.
Registam no PR os riscos, hipóteses e limitações concretas. As operações reservadas
seguem o AGENTS.md; não são necessárias novas autorizações de processo.

## 6. Como pedir uma aplicação

Um pedido novo começa por um briefing em [modelo de briefing](25-modelo-de-briefing-de-modulo.md).
O proprietário responde às secções de limites e riscos antes de qualquer worker começar.
