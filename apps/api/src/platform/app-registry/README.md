# Registo de aplicações e seletor de módulos (plataforma)

**Issue de origem:** [#29](https://github.com/guiazca/home-erp/issues/29) e [#30](https://github.com/guiazca/home-erp/issues/30) (fechadas; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** só esta pasta. Sem código, rotas ou tabelas.

**Objetivo:** saber que aplicações existem, quais estão ativas por instância e por agregado, e qual é a aplicação inicial de cada utilizador.

**Limites** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md), ponto 7):

- O servidor decide: um guard recusa as rotas de uma aplicação desativada. A interface só esconde.
- Desativar não apaga dados. Uma preferência não concede permissões.
- Não redefine pessoas, papéis nem visibilidade ([ADR-0018](../../../../../docs/decisions/ADR-0018-people-holders-and-invites.md), [ADR-0035](../../../../../docs/decisions/ADR-0035-papeis-do-agregado.md), [ADR-0050](../../../../../docs/decisions/ADR-0050-visibilidade-global-do-agregado.md)).
- É plataforma: não importa de nenhuma aplicação. O perfil do utilizador já existe em `apps/api/src/people`.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`.
