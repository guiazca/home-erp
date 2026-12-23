# Central de e-mails (API)

**Objetivo:** ligar várias contas de e-mail ao mesmo household, com autorização OAuth por conta.
**Issue:** [#4](https://github.com/guiazca/home-erp/issues/4) (fechada; planeamento).
**Estado:** só estrutura. Sem integração, sem leitura de e-mails, sem credenciais.

**Responsabilidades (futuras):** contas por household, consentimento e desligamento, seleção de contas afetadas.
**Limites:** não lê nem apaga e-mails nesta fase; não armazena tokens; não acede a tabelas de outros módulos; todo o acesso filtra por `household_id`.
**Dependências:** identidade e household ([ADR-0020](../../../../../docs/decisions/ADR-0020-access-control.md)).
**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`.
**Ficheiros partilhados:** `apps/api/src/app.module.ts` (registo), `packages/i18n/locales/*`.
