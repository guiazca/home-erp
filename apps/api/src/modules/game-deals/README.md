# Monitor de jogos e promoções (API)

**Chave:** `game-deals` · **Issue de origem:** [#34](https://github.com/guiazca/home-erp/issues/34) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** classificador de ofertas gratuitas (`domain/free-offer.ts`), regras puras de alerta de anúncio e de aviso de expiração, que saltam jogos já possuídos (`domain/offer-alert.ts`, sem envio ainda), adaptador da Epic só de leitura (`suppliers/epic/`) com `fetch` injetado e testes com fixtures sintéticas, e histórico de tentativas de resgate (`claims/`, tabela privada `claim_attempts` com `householdId`; testes com PostgreSQL em `apps/api/test/integration/game-deals/`). Ciclo de resgate (`domain/claim-cycle.ts`) com verificação opcional na biblioteca: um resgate só conta como `CLAIMED` se a biblioteca confirmar o jogo; caso contrário é falha temporária (`unverified`, com retry). Declaração de capacidades por loja (`domain/supplier-capabilities.ts`), com regras de validação; a Epic e a Steam estão declaradas só como leitura. A leitura de cada loja corre em segundo plano no processo da API (`jobs/free-offer-refresh.scheduler.ts`), de seis em seis horas, ou uma hora depois de uma falha; `supplier_checks` guarda o resultado, que o ecrã mostra. Cada pessoa pode marcar um jogo como resgatado (`claims/manual-claims.ts`): é a palavra dela, guardada em `claim_attempts` com `accountRef` `manual:<userId>`, e não uma verificação na loja. O resgate automático está aprovado (ADR-0059) mas ainda não está ligado: nada no processo corre o ciclo de resgate. O ecrã explica cada motivo por que um jogo não pode ser resgatado. Hoje a lista só pode mostrar «grátis agora», «expirado» ou «moeda não suportada» (a moeda vem da loja e fica no catálogo). Jogos pagos ou só para subscritores são recusados na leitura e não entram na lista. «Já possui» aparece nos jogos que a pessoa marcou. A Steam (`suppliers/steam/`) é lida da página inicial da loja: só se veem os jogos em promoção a zero que ela destaca, sem pacotes nem conjuntos. A porta de resgate da Steam (`steam-claim.ts`) existe só com testes simulados e nada a chama. O ecrã mostra a última leitura de cada loja, para ver qual está desatualizada. Sem notificações nem outras lojas ainda.

**Objetivo:** acompanhar preços de jogos, promoções e ofertas gratuitas em lojas legítimas.

**Limites:** domínio próprio, separado do seguidor de preços. A reutilização do motor de monitorização de `price-tracking` decide-se quando a segunda das duas aplicações precisar dele. Dentro da tarefa, implementar e testar adaptadores de APIs públicas ou páginas públicas quando permitido, com limites de frequência e respeito por termos e controlos de acesso. Uma fonte restrita não bloqueia as restantes.

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/game-deals/...`; tabelas no esquema PostgreSQL `game_deals`; modelos em `apps/api/prisma/game-deals.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`. Tarefas em segundo plano em `jobs/`, nunca dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/game-deals/`.
- Textos em `packages/i18n/locales/pt-PT/game-deals.json` e `errors-game-deals.json`.
- Interface em `apps/web/src/modules/game-deals/`.
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.
