# Seletor de módulos (API)

**Objetivo:** registo transversal dos módulos ativos por household, para o utilizador escolher o que usa.
**Issue:** [#29](https://github.com/guiazca/home-erp/issues/29) (fechada; futuro transversal).
**Estado:** só estrutura. Sem persistência nem endpoints.

**Limites:** não redefine pessoas nem visibilidade ([ADR-0018](../../../../../docs/decisions/ADR-0018-people-holders-and-invites.md), [ADR-0046](../../../../../docs/decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md)). Desligar um módulo não pode afetar o financeiro.
**Decisão pendente:** se altera fronteiras de módulo, precisa de ADR próprio.
**Ficheiros partilhados:** `apps/api/src/app.module.ts`.
