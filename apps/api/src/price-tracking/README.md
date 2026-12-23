# Seguidor de preços (API)

**Objetivo:** acompanhar preços de produtos e alertar quando atingem um valor-alvo.
**Issue:** [#26](https://github.com/guiazca/home-erp/issues/26) (fechada; projeto).
**Estado:** só estrutura. Sem consulta a lojas, sem histórico, sem alertas.

**Responsabilidades (futuras):** produtos a seguir, histórico de preços, alvos e alertas.
**Limites:** domínio próprio, sem dependências do financeiro; valores monetários em decimal, nunca `number`.
**Comandos:** `pnpm --filter @home-erp/api test`.
**Ficheiros partilhados:** `apps/api/src/app.module.ts`, `packages/i18n/locales/*`.
