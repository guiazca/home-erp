# Seguidor de preços (interface)

**Chave:** `price-tracking`. Só esta pasta. Ecrã em `/acompanhamento-precos`: lista, histórico e edição do preço-alvo. Sem entrada de menu.

Ecrãs e componentes próprios ficam aqui. Planeado, ainda não existe neste ramo: registo na aplicação (`apps/web/src/shell/registry.ts`, pasta `apps/web/src/shell` inexistente) e testes E2E em `apps/web/e2e/price-tracking/` (pasta por criar). Estado real: só a pasta e este README existem. O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/price-tracking/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
