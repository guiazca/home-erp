# Seguidor de preços (API)

**Chave:** `price-tracking` · **Issue de origem:** [#26](https://github.com/guiazca/home-erp/issues/26) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** Gate 5C, aberto a 24/12/2026 ([ADR-0053](../../../../../docs/decisions/ADR-0053-seguidor-de-precos.md)). Entregue: extração em `extraction/` (JSON-LD, metadados, validação de URL; o `robots.txt` deixou de ser lido, ADR-0061), esquema, serviço e rotas de leitura e de preço-alvo (`GET /api/v1/price-tracking/items`, `GET .../items/:id/observations`, `PATCH .../items/:id/target`, `PATCH .../items/:id/status` para pausar e retomar, `DELETE .../items/:id` para remover o produto com o seu histórico e alertas, em cascata na base de dados; só o proprietário do agregado, ADR-0053; outro household recebe 404). Adicionar por URL: `POST /api/v1/price-tracking/items` valida a URL sem a ler e responde 202 com o item `pendente` (`lastCheckedAt` nulo, `lastFailureReason: pending`); a primeira leitura é a tarefa `price-tracking.fetch-item` em `platform/jobs`. Verificação periódica: `jobs/price-check-scheduler.ts` corre no processo da API de hora a hora (primeiro arranque incluído), enfileira as leituras devidas de cada household (itens ativos sem leitura há 6 horas, nunca lidos primeiro, até 50 por household) e drena um lote de 10 tarefas. Não corre durante manutenção. Alertas dentro da aplicação: `GET /api/v1/price-tracking/alerts` (mais recentes primeiro, lidos e não lidos) e `PATCH /api/v1/price-tracking/alerts/:id/read` (a primeira leitura fica registada; outro household recebe 404). Motivos de alerta: `TARGET_REACHED` (o preço atinge o alvo pela primeira vez, sem repetir enquanto continua abaixo) e `PRICE_DROP` (o preço é inferior à observação anterior, na mesma moeda; cada descida alerta, e a primeira observação não alerta). Uma verificação pode gerar os dois. A interface ainda não mostra os alertas. Notificações por canais externos (e-mail, push) continuam fora do âmbito (ADR-0053 §8, Gate 6). A verificação das lojas deixou de ser condição de funcionamento (ADR-0061); o registo em `docs/operations/27-seguidor-de-precos-lojas.md` é só histórico. A interface está em `apps/web/src/modules/price-tracking/`.

**Nota:** a tarefa `fetch-item` lê um produto e é consumida por `jobs/drain-queue.ts`, com lote limitado, motivos de falha fixos e sem guardar mensagens de erro brutas. O consumidor é o agendador de `jobs/price-check-scheduler.ts`, dentro do processo da API (decisão desta fase, reversível: retirar o provider do módulo desliga-o). Duplicados são possíveis: um item ainda na fila pode ser enfileirado de novo na passagem seguinte, e cada leitura grava uma observação. Um item pendente não recebe segunda tarefa ao repetir o pedido. Um item pendente sem leitura (tarefa inicial perdida entre a escrita do item e o enfileiramento) é reenfileirado na passagem seguinte, porque nunca foi lido e ordena primeiro (teste em `application/due-checks.spec.ts`).

**Objetivo:** acompanhar o preço de produtos e de passagens de avião ao longo do tempo e avisar quando atingem um valor-alvo.

**Limites:** consulta a lojas só por páginas públicas, com limites de frequência e sem contornar CAPTCHAs ou autenticação (ADR-0053; o `robots.txt` deixou de ser lido, ADR-0061). Impedimentos de uma loja ficam registados no seu adaptador. Montantes em decimal, nunca `number`.

**Desenvolvimento:** dentro da tarefa atribuída, implementar URLs de produtos, preço-alvo, histórico, alertas e adaptadores de fontes. Usar APIs públicas e dados estruturados (JSON-LD/Schema.org), ou scraping responsável de páginas públicas quando permitido; respeitar frequência e controlos de acesso (o `robots.txt` deixou de ser lido, ADR-0061). Não exigir afiliação ou aprovação individual de cada loja para escrever código. Se uma fonte estiver bloqueada, documentar e continuar com outras ou mocks. Credenciais reais e custos seguem AGENTS.md. Montantes em decimal, nunca `number`.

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
