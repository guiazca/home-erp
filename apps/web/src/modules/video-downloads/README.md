# Downloader de vídeos (interface)

**Chave:** `video-downloads`. Só esta pasta: sem ecrãs, rotas ou entrada de menu.

Ecrãs e componentes próprios ficam aqui. Planeado, ainda não existe neste ramo: registo na aplicação (`apps/web/src/shell/registry.ts`, pasta `apps/web/src/shell` inexistente) e testes E2E em `apps/web/e2e/video-downloads/` (pasta por criar). O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/video-downloads/README.md).

**Estado:** primeiro incremento de interface. `VideoDownloadsPage.tsx` pede um endereço e um formato (melhor qualidade ou só áudio), mostra a lista de pedidos com estado e cancela os que estão em fila (`api.ts`, rotas `/video-downloads/jobs`). Textos em `packages/i18n/locales/pt-PT/video-downloads.json`. Testes unitários com `mockApi` (cobertura 100% do código novo). Mostra a percentagem de progresso da tentativa em curso, só quando é conhecida. Ainda não está ligada a navegação: o registo em `apps/web/src/shell/registry.ts` referido acima não existe neste ramo, pelo que a página não é acessível pela aplicação. Ainda sem história no Storybook e sem testes E2E em `apps/web/e2e/video-downloads/`.

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
