# Registo de aplicações (plataforma)

**Issue de origem:** [#29](https://github.com/guiazca/home-erp/issues/29) e [#30](https://github.com/guiazca/home-erp/issues/30) (fechadas; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** protótipo de estudo da proposta ADR-0059 (ainda não aceite). Instala e desativa aplicações por instância.

**O que faz:**

- Sabe que aplicações vêm na versão, a partir dos manifestos (`modules/<chave>/manifest.ts`), reunidos em `src/app-manifests.ts`.
- Guarda o estado por instância em `core.app_installations`. Sem linha: disponível. Com linha: ativa ou desativada.
- Um guard global recusa `/api/v1/<chave>/...` quando a aplicação não está ativa (`APP_NOT_ACTIVE`). A interface só esconde o que o servidor já recusa.
- Só o administrador da instância instala e desativa. Cada mudança grava um evento de auditoria.
- Desativar não apaga dados.
- Na interface, `/` é o ecrã inicial: um quadrado por aplicação ativa com ecrãs, e um clique entra nela. Dentro de uma aplicação o menu mostra só essa aplicação e a volta ao início. O painel do Financeiro passou para `/financeiro`. Cada pessoa escolhe a sua página inicial no perfil; sem escolha, fica no ecrã inicial.

**Rotas:** `GET /api/v1/apps`, `POST /api/v1/apps/:key/install`, `POST /api/v1/apps/:key/deactivate`.

**Limites** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md), ponto 7):

- É plataforma: não importa de nenhuma aplicação. O módulo raiz entrega-lhe os manifestos.
- Uma preferência não concede permissões. Não redefine pessoas, papéis nem visibilidade ([ADR-0018](../../../../../docs/decisions/ADR-0018-people-holders-and-invites.md), [ADR-0035](../../../../../docs/decisions/ADR-0035-papeis-do-agregado.md), [ADR-0050](../../../../../docs/decisions/ADR-0050-visibilidade-global-do-agregado.md)).

**O que o protótipo não faz:**

- A migration marca como instaladas as quatro aplicações que já respondiam. Uma instalação nova começa com todas ativas; a decisão sobre começar sem nenhuma está por tomar.
- Não há preparação ao instalar: as categorias por omissão do Financeiro continuam a ser criadas no registo.
- Não para tarefas em segundo plano de uma aplicação desativada.
- Não há ativação por agregado nem acesso por membro.
- O servidor MCP e os scripts de backup não foram verificados com aplicações desativadas.
- Os testes E2E foram adaptados (`navigation.helper.ts`, novo `inicio.spec.ts`), mas a suite completa não foi corrida: só `inicio`, `dashboard`, `jornada` e `contas`, numa base vazia local.
- A lista de páginas iniciais continua escrita à mão no servidor (`platform/people/start-pages.ts`) e na interface.

**Testes:** `app-manifests.spec.ts` (manifestos, prefixos das rotas), `platform/app-registry/*.spec.ts`, `test/integration/http/app-activation-http.itest.ts`.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`.
