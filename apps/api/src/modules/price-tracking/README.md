# Seguidor de preços (API)

**Chave:** `price-tracking` · **Issue de origem:** [#26](https://github.com/guiazca/home-erp/issues/26) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** Gate 5C, aberto a 24/12/2026 ([ADR-0053](../../../../../docs/decisions/ADR-0053-seguidor-de-precos.md)). Entregue: extração em `extraction/` (JSON-LD, metadados, `robots.txt`, validação de URL), esquema, serviço e rotas de leitura e de preço-alvo (`GET /api/v1/price-tracking/items`, `GET .../items/:id/observations`, `PATCH .../items/:id/target`, `PATCH .../items/:id/status` para pausar e retomar). Adicionar por URL: `POST /api/v1/price-tracking/items` valida a URL sem a ler e responde 202 com o item `pendente` (`lastCheckedAt` nulo, `lastFailureReason: pending`); a primeira leitura é a tarefa `price-tracking.fetch-item` em `platform/jobs`. Por fazer: consumidor da fila (worker), verificação periódica, notificações, Storybook e verificação das lojas (ver `docs/operations/26-seguidor-de-precos-lojas.md`, bloqueada em 27/12/2026). A interface está em `apps/web/src/modules/price-tracking/`.

**Nota:** a tarefa `fetch-item` existe e está testada (`jobs/fetch-item.ts`). `jobs/drain-queue.ts` executa as tarefas devidas da fila, com lote limitado, motivos de falha fixos e sem guardar mensagens de erro brutas; ainda não está ligado a nenhum processo. Por isso **nada a consome em produção**: o processo que corre o worker não foi decidido. Até lá, um item criado por URL fica `pendente` e sem leitura. Um item pendente não recebe segunda tarefa ao repetir o pedido. Por resolver: reenfileirar itens pendentes antigos, se a tarefa inicial se perder entre a escrita do item e o enfileiramento.

**Objetivo:** acompanhar o preço de produtos e de passagens de avião ao longo do tempo e avisar quando atingem um valor-alvo.

**Limites:** consulta a lojas só por páginas públicas, com `robots.txt`, limites de frequência e sem contornar CAPTCHAs ou autenticação (ADR-0053). Impedimentos de uma loja ficam registados no seu adaptador. Montantes em decimal, nunca `number`.

**Desenvolvimento:** dentro da tarefa atribuída, implementar URLs de produtos, preço-alvo, histórico, alertas e adaptadores de fontes. Usar APIs públicas e dados estruturados (JSON-LD/Schema.org), ou scraping responsável de páginas públicas quando permitido; respeitar termos, robots.txt, frequência e controlos de acesso. Não exigir afiliação ou aprovação individual de cada loja para escrever código. Se uma fonte estiver bloqueada, documentar e continuar com outras ou mocks. Credenciais reais e custos seguem AGENTS.md. Montantes em decimal, nunca `number`.

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/price-tracking/...`; tabelas no esquema PostgreSQL `price_tracking`; modelos em `apps/api/prisma/price-tracking.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`. Tarefas em segundo plano em `jobs/`, nunca dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/price-tracking/`.
- Textos em `packages/i18n/locales/pt-PT/price-tracking.json` e `errors-price-tracking.json`.
- Interface em `apps/web/src/modules/price-tracking/`.
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.
