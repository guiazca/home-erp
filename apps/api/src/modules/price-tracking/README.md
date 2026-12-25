# Seguidor de preços (API)

**Chave:** `price-tracking` · **Issue de origem:** [#26](https://github.com/guiazca/home-erp/issues/26) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** Gate 5C, aberto a 24/12/2026 ([ADR-0053](../../../../../docs/decisions/ADR-0053-seguidor-de-precos.md)). Entregue: extração em `extraction/` (JSON-LD, metadados, `robots.txt`, validação de URL), esquema, serviço e rotas de leitura e de preço-alvo (`GET /api/v1/price-tracking/items`, `GET .../items/:id/observations`, `PATCH .../items/:id/target`). Por fazer: adicionar por URL e verificação periódica (ver nota abaixo), worker e Storybook. A interface está em `apps/web/src/modules/price-tracking/`.

**Nota:** o pedido de adicionar produto por URL faz uma extração de rede, e o ADR-0053 §8 proíbe trabalho externo dentro de um pedido HTTP. Essa rota fica por expor até o proprietário decidir o caminho (fila assíncrona com estado `pendente` ou outra solução).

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
