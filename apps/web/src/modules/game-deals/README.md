# Monitor de jogos e promoções (interface)

**Chave:** `game-deals`. Só esta pasta: sem ecrãs, rotas ou entrada de menu.

Ecrãs e componentes próprios ficam aqui. A aplicação regista-se com uma linha em `apps/web/src/shell/registry.ts` e é carregada sob pedido. Testes E2E em `apps/web/e2e/game-deals/`. O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/game-deals/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
