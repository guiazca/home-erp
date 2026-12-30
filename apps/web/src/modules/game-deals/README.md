# Monitor de jogos e promoções (interface)

**Chave:** `game-deals`.

Ecrãs e componentes próprios ficam aqui. Ecrã em `/jogos-gratis`: lista, abrir a loja e marcar o que já foi resgatado. O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/game-deals/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
