# Monitor de jogos e promoções (API)

**Objetivo:** acompanhar preços de jogos, promoções e ofertas gratuitas.
**Issue:** [#34](https://github.com/guiazca/home-erp/issues/34) (fechada; ideia de backlog).
**Estado:** só estrutura. A issue pede nova orientação do proprietário antes de qualquer código de funcionalidade.

**Limites:** domínio separado do seguidor de preços; só lojas legítimas; sem scraping não autorizado.
**Comandos:** `pnpm --filter @home-erp/api test`.
**Ficheiros partilhados:** `apps/api/src/app.module.ts`, `packages/i18n/locales/*`.
