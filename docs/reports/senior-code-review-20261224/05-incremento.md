# Incremento do review — 25/12/2026

> Esta execução fechou a parte do código que nenhum dos cinco dias tinha lido ou
> mencionado. Não corrige nada. Código revisto: `origin/main` em `01ef7de2c8a48f613b2138a90f8c6bf1d9750361`.
> Os achados ficam numerados `INC-01` a `INC-45`, por ordem de lote.

## Porque existe

O `00-relatorio.md` declara cobertura total da lista de trabalho, mas a conferência
contra `git ls-tree -r origin/main` mostrou 128 ficheiros de código (126 de código e
2 de licença/atributos) cujo nome não aparece em nenhum documento do review. Este
incremento lê esses 126 ficheiros.

## Cobertura desta execução

Quatro lotes, lidos em duas rondas de dois subagentes. Cada subagente leu cada ficheiro
por inteiro (`git show origin/main:<ficheiro>`) e declarou o resultado por ficheiro.

| Lote | Ficheiros | Lidos por inteiro | Achados |
| --- | --- | --- | --- |
| 0 | 32 | 32 / 32 | 9 |
| 1 | 32 | 32 / 32 | 11 |
| 2 | 32 | 32 / 32 | 14 |
| 3 | 30 | 30 / 30 | 11 |
| **Total** | **126** | **126 / 126** | **45** |

Lista completa, por lote, em `05-incremento.md` § Ficheiros (abaixo).

### Ficheiros lidos (lote 0)
apps/api/prisma.config.ts; apps/api/scripts/copy-catalog.mjs; apps/api/src/modules/finance/contracts/allocations.ts; apps/api/src/modules/finance/imports/card-lines.ts; apps/api/src/modules/finance/imports/imported-lines.ts; apps/api/src/modules/finance/imports/line-accounting.ts; apps/api/src/modules/finance/imports/millennium-bcp.ts; apps/api/src/modules/finance/imports/reason.ts; apps/api/src/modules/finance/imports/reconciliation.ts; apps/api/src/modules/finance/imports/statement-format.ts; apps/api/src/modules/finance/recurring/due-dates.ts; apps/api/src/modules/finance/refunds/refund-amounts.ts; apps/api/src/modules/finance/refunds/refund-effects.ts; apps/api/src/modules/finance/reports/balances.ts; apps/api/src/modules/finance/transfers/transfer-pairing.ts; apps/api/src/modules/game-deals/domain/claim-eligibility.spec.ts; apps/api/src/modules/game-deals/domain/claim-eligibility.ts; apps/api/src/modules/mail/domain/mail-cleanup.spec.ts; apps/api/src/modules/mail/domain/mail-cleanup.ts; apps/api/src/modules/mail/domain/mail-sender-ranking.spec.ts; apps/api/src/modules/mail/domain/mail-sender-ranking.ts; apps/api/src/modules/video-downloads/domain/download-progress.spec.ts; apps/api/src/modules/video-downloads/domain/download-progress.ts; apps/api/src/modules/video-downloads/domain/queue-limits.spec.ts; apps/api/src/modules/video-downloads/domain/queue-limits.ts; apps/api/src/modules/video-downloads/domain/temp-cleanup.spec.ts; apps/api/src/modules/video-downloads/domain/temp-cleanup.ts; apps/api/src/platform/attachments/attachment-types.spec.ts; apps/api/src/platform/attachments/attachment-types.ts; apps/api/src/platform/attachments/attachments.module.ts; apps/api/src/platform/attachments/attachments.service.spec.ts; apps/api/src/platform/auth/access-roles.spec.ts.

### Ficheiros lidos (lote 1)
apps/api/src/platform/auth/access-roles.ts; auth/auth.module.ts; auth/credential-throttle.persistence.spec.ts; auth/credential-throttle.spec.ts; auth/default-categories.ts; auth/failure-store.ts; auth/invites.controller.ts; auth/invites.service.ts; auth/login-throttle.spec.ts; auth/members.service.spec.ts; auth/password-reset.spec.ts; auth/password-reset.ts; auth/passwords.spec.ts; auth/prisma-failure-store.ts; auth/register-instance.spec.ts; auth/session-cookie.ts; backup/backup-audit-log.spec.ts; backup/backup.module.ts; cli/preflight.ts; config/env.spec.ts; health/health.controller.ts; health/health.module.ts; http/compressed-body.spec.ts; http/correlation.middleware.spec.ts; http/correlation.middleware.ts; http/http-texts.spec.ts; http/json-depth.middleware.ts; http/message-codes.spec.ts; http/moved-texts-auth.spec.ts; http/moved-texts-calendar.spec.ts; http/moved-texts-recurring-transfers.spec.ts; http/moved-texts-shared.spec.ts.

### Ficheiros lidos (lote 2)
apps/api/src/platform/http/moved-texts-system.spec.ts; http/moved-texts.spec.ts; http/nul-byte.middleware.spec.ts; http/nul-byte.middleware.ts; http/problem-details-413.spec.ts; http/problem-details.catalog-detail.spec.ts; http/problem-details.code.spec.ts; http/problem-details.message-code.spec.ts; http/problem-details.overflow.spec.ts; http/problem-details.prisma-logs.spec.ts; http/problem-details.transaction-timeout.spec.ts; http/same-origin.spec.ts; http/validation-catalog-codes.spec.ts; http/validation-errors.spec.ts; http/validation-errors.ts; instance/installation.spec.ts; instance/instance.controller.ts; instance/instance.module.ts; instance/instance.service.ts; maintenance/maintenance.middleware.ts; maintenance/maintenance.module.ts; maintenance/maintenance.service.ts; maintenance/renewal.spec.ts; oauth/oauth-rate-limit.spec.ts; oauth/oauth-rate-limit.ts; oauth/oauth-rules.spec.ts; oauth/oauth.controller.ts; people/assert-person.ts; people/avatar.ts; people/people.module.ts; people/start-pages.ts; prisma/loggable-error.ts.

### Ficheiros lidos (lote 3)
apps/api/src/platform/prisma/prisma.module.ts; prisma/prisma.service.ts; system/build-info.ts; system/system.module.ts; system/system.spec.ts; types/unpdf.d.ts; apps/api/src/refusal-texts.spec.ts; shared/household-today.ts; shared/idempotent-write.ts; shared/today.ts; shared/transfer-legs.ts; apps/api/test/fixtures/body-parser-server.cjs; test/integration/api-token.itest.ts; test/integration/credential-failures.itest.ts; test/integration/http/login-lockout-http.itest.ts; test/integration/invites-acceptance.itest.ts; apps/backup-agent/src/backups.spec.ts; backups.ts; compat-cli.spec.ts; compat.spec.ts; destinations.ts; main.spec.ts; quiescence.ts; recover-script.spec.ts; rehearsal-scripts.spec.ts; restore-leftovers.spec.ts; retention-parity.spec.ts; runner.spec.ts; sanitize.spec.ts; sanitize.ts.

### Ficheiros fora da lista
- O agente do lote 1 executou um script mínimo de Nest no scratchpad (com o `node_modules` da árvore principal) para reproduzir INC-10 e INC-11, e apagou-o a seguir. Não alterou o repositório.
- O agente do lote 3 leu `apps/api/src/platform/cli/api-token.ts` (fora do lote) para verificar o `api-token.itest.ts`; INC-35 e INC-36 vêm daí.

## Achados novos (INC-01 a INC-45)

Severidade: 1 alto, 10 médios, 34 baixos. Estado: "confirmado" = verificado no código
lido; "plausível" = depende de algo fora do lote ou de execução, não medido.

Numeração: lote 0 = INC-01 a INC-09; lote 1 = INC-10 a INC-20; lote 2 = INC-21 a INC-34; lote 3 = INC-35 a INC-45.

### Lote 0

**INC-01 — Remetente normalizado no ranking mas comparado de forma exata na limpeza — médio — confirmado**
- Onde: `apps/api/src/modules/mail/domain/mail-cleanup.ts:44` (e `mail-sender-ranking.ts:18`).
- Descrição: `rankSenders` devolve o remetente com `trim().toLowerCase()`, mas `planTrashBatch` compara com `selection.senders.includes(candidate.sender)` sem normalizar. `groupSubscriptions` também não normaliza.
- Cenário: o utilizador escolhe `shop@example.test` no ranking e as mensagens de `Shop@Example.test ` ficam fora do plano, sem aviso. Hoje é latente (não há rotas).
- Recomendação: uma só função de normalização usada nos dois lados, com teste.

**INC-02 — `olderThanDays` sem validação: zero ou negativo seleciona toda a caixa — médio — confirmado**
- Onde: `mail-cleanup.ts:40` e `:47-49`.
- Cenário: um campo vazio convertido em 0 produz um plano para mover toda a caixa para a lixeira. Há pré-visualização e confirmação, e ainda não há rotas.
- Recomendação: exigir inteiro positivo (como `temp-cleanup` faz com `maxAgeMs`) e testar 0, negativo, `NaN` e a fronteira.

**INC-03 — Plano de limpeza e ranking perdem a ligação entre mensagem e conta — médio — confirmado (estrutura); impacto plausível**
- Onde: `mail-cleanup.ts:65-66` (e `mail-sender-ranking.ts:15`).
- Descrição: o plano devolve `providerMessageIds` e `accountIds` em listas separadas. O ranking não tem conta. Um id de fornecedor só identifica a mensagem dentro da respetiva caixa.
- Cenário: com duas contas, a execução não sabe a que caixa enviar cada id, e pode atuar na mensagem errada se houver ids repetidos.
- Recomendação: devolver pares `{accountId, providerMessageId}` ou agrupar por conta.

**INC-04 — Contagem de candidatos a transferência diverge das regras do emparelhamento — médio — confirmado**
- Onde: `apps/api/src/modules/finance/reports/balances.ts:67-82` (e `reports/reports.service.ts:293-306`); regra em `transfers/transfer-pairing.ts:51`.
- Descrição: a contagem exclui diferenças de exatamente 3 dias (`>= WINDOW_MS`), mas o emparelhamento aceita-as. Inclui débitos de cartão de crédito (só exclui `MEAL_BENEFIT`), que o ecrã de emparelhamento rejeita, e ignora o câmbio.
- Cenário: uma compra no cartão e uma receita igual no banco contam como candidatos que nunca são propostos; um par a 3 dias é proposto e não contado. A web declara `transferCandidateCount` em `api.ts` sem que encontremos onde o mostre.
- Recomendação: remover o campo ou derivá-lo das mesmas regras de `isPairable`, com teste na fronteira dos 3 dias.

**INC-05 — Atribuição gananciosa de ligações deixa linhas sem candidato havendo movimento livre — baixo — confirmado**
- Onde: `apps/api/src/modules/finance/imports/reconciliation.ts:59-68`.
- Cenário: A (dia 10) tem t1 (dia 9) e t2 (dia 11); B (dia 8) só tem t1. A fica com t1, B fica sem proposta, t2 sobra, e B pode ser criada em duplicado.
- Recomendação: servir primeiro as linhas com menos candidatos, ou emparelhamento máximo; teste deste caso.

**INC-06 — Verificação do saldo do extrato Millennium é abandonada em silêncio — baixo — confirmado**
- Onde: `apps/api/src/modules/finance/imports/millennium-bcp.ts:102`.
- Cenário: uma linha com montante que `toScaled` não entende (separador de milhares, rodapé) faz a função devolver só os avisos anteriores. O utilizador não sabe que a soma não foi conferida.
- Recomendação: aviso «soma não verificada», ou ignorar linhas sem montante nem saldo.

**INC-07 — `tempRoot` igual a `/` é aceite; `activePaths` só protege caminhos exatos — baixo — confirmado (o segundo ponto é plausível e depende do chamador)**
- Onde: `apps/api/src/modules/video-downloads/domain/temp-cleanup.ts:27-35`.
- Cenário: com `/`, `root` fica vazio e o prefixo passa a `/`, selecionando qualquer caminho absoluto antigo. Uma configuração errada leva o futuro executor a apagar ficheiros fora da pasta temporária.
- Recomendação: rejeitar `/`, proteger por prefixo os caminhos ativos, testar ambos.

**INC-08 — Elegibilidade de reclamação falha em aberto com datas inválidas e ignora o início da oferta — baixo — plausível**
- Onde: `apps/api/src/modules/game-deals/domain/claim-eligibility.ts:39`.
- Descrição: `endsAt` inválido dá `NaN <= now`, que é falso, e a oferta passa como elegível. `ClaimCandidate` não tem `startsAt`.
- Cenário: candidato reconstruído de dados corrompidos ou de oferta futura seria reclamado. O adaptador Epic atual já filtra ambos, e não há consumidor desta função.
- Recomendação: bloquear datas inválidas, verificar `startsAt`, com testes.

**INC-09 — Build passa com catálogo de erros vazio — baixo — confirmado**
- Onde: `apps/api/scripts/copy-catalog.mjs:13-24`.
- Cenário: se nenhum `errors*.json` corresponder, o script escreve `{}` e termina com sucesso. Os utilizadores veem códigos em vez de textos, porque `error-catalog.ts` prefere o ficheiro fundido quando existe.
- Recomendação: falhar o build se o total de códigos for zero.

### Lote 1

**INC-10 — O log de pedidos regista `path: "/"` em vez da rota — médio — confirmado**
- Onde: `apps/api/src/platform/http/correlation.middleware.ts:36` (montagem em `app.module.ts:83`).
- Descrição: o middleware é montado com `forRoutes('{*path}')` e o Express retira o prefixo montado. Reprodução: `/api/v1/people/abc?q=1` e `/health/ready` deram `req.path = "/"`. `maintenance.middleware.ts:20` já comenta isto e usa `originalUrl`.
- Cenário: num 500 ou num pedido lento, o log não diz que endpoint foi.
- Recomendação: usar `originalUrl` sem a query string. `correlation.middleware.spec.ts:9` usa um `req` falso com o caminho completo e não deteta o problema; falta teste com a aplicação real.

**INC-11 — Recusas dos middlewares globais sem log, `correlationId` e `messageCode` — baixo — confirmado**
- Onde: `apps/api/src/platform/http/json-depth.middleware.ts:25-34` (ordem em `main.ts:42-44`).
- Descrição: pedidos recusados por origem, byte NUL ou profundidade não geram linha de log nem cabeçalho de correlação (ordem confirmada na reprodução). O corpo da recusa por profundidade não traz `messageCode`; `http-texts.spec.ts:106-111` fixa esse formato.
- Recomendação: aplicar a correlação com `app.use` antes destes guardas; devolver `messageCode` e `correlationId`.

**INC-12 — A guarda do catálogo não vê códigos que não sejam literais diretos — médio — confirmado**
- Onde: `apps/api/src/platform/http/message-codes.spec.ts:36`.
- Descrição: a regex só apanha `messageCode: 'X'`. Escapam os ternários (`invites.service.ts:91`, `ledger.service.ts:283` e `321`, `assets.service.ts:139`, `portfolios.service.ts:111`), códigos passados por variável (`auth.service.ts:113`) e `textOrCode('X')`.
- Cenário: um código novo num ternário, sem entrada no catálogo, passa o CI e a pessoa vê a chave em bruto.
- Recomendação: análise por AST, ou recolher todos os literais dentro de `messageCode` e os argumentos de `textOrCode`.

**INC-13 — Convite ligado a pessoa não é revalidado na aceitação — baixo — confirmado**
- Onde: `apps/api/src/platform/auth/invites.service.ts:83-112, 164-175`.
- Descrição: `assertPerson` só corre na criação, fora da transação. Nem `claim` nem `joinByInvite` (`auth.service.ts:257-267`) revalidam se a pessoa está arquivada; nada revoga convites ao arquivar. Podem existir vários convites pendentes para a mesma pessoa. A consulta da linha 85 não filtra por `householdId` (sem fuga hoje, porque a pessoa já foi validada).
- Cenário: a pessoa é arquivada depois do convite e a aceitação cria um acesso ligado a pessoa arquivada.
- Recomendação: revalidar dentro da transação de registo; recusar ou substituir convites pendentes da mesma pessoa; acrescentar o filtro.

**INC-14 — Retenção das falhas duplica a janela do limite — baixo — confirmado**
- Onde: `apps/api/src/platform/auth/prisma-failure-store.ts:6` (`WINDOW_MS` em `credential-throttle.ts:7`).
- Cenário: a janela aumenta, o armazém continua a apagar aos 10 minutos, e um reinício esquece tentativas ainda válidas.
- Recomendação: uma só constante exportada.

**INC-15 — Teste de corpos comprimidos não cobre o parser `raw` — baixo — confirmado**
- Onde: `apps/api/src/platform/http/compressed-body.spec.ts:19` (fixture `apps/api/test/fixtures/body-parser-server.cjs`).
- Descrição: a fixture diz replicar `main.ts` mas só configura `json` e `urlencoded`. O `main.ts` também tem o `raw` dos anexos, com limite próprio e antes da autenticação.
- Recomendação: acrescentar o `raw` à fixture, com casos de bytes a mais e de limite comprimido.

**INC-16 — Sem teste das categorias por omissão criadas no registo — baixo — plausível**
- Onde: `apps/api/src/platform/auth/register-instance.spec.ts:57-70`.
- Descrição: `category.create` só é verificado no caso recusado (linha 77). Nada verifica a hierarquia, o `householdId` ou o papel `OWNER`. A pesquisa em `apps/api/test` não encontrou cobertura, mas não se leram todos os testes de integração.
- Recomendação: verificar essas chamadas no caso de sucesso.

**INC-17 — Testes de recusas HTTP não exercitam os serviços — baixo — confirmado**
- Onde: `apps/api/src/platform/http/moved-texts-auth.spec.ts:54-109`.
- Descrição: as exceções são construídas à mão no teste, por isso só testam o filtro. Se um serviço passar a lançar outro código ou estado, o teste continua verde.
- Recomendação: provocar as recusas através dos serviços, ou remover a parte redundante.

**INC-18 — `LoginThrottle.attempt` é código morto — baixo — confirmado**
- Onde: `apps/api/src/platform/auth/login-throttle.ts:38-42` (visto via `login-throttle.spec.ts`).
- Descrição: não há chamadas em `apps/api/src`; o `CredentialThrottle` usa `blockedFor` e `recordFailure`.
- Recomendação: remover.

**INC-19 — `COOKIE_SECURE` mal escrito desliga o cookie seguro em produção — baixo — confirmado**
- Onde: `apps/api/src/platform/config/env.ts` (`loadConfig`, `cookieSecure`).
- Descrição: qualquer valor não vazio diferente de `true` (por exemplo `1` ou `yes`) dá `false`. `env.spec.ts` só testa `false` e o valor por omissão.
- Recomendação: aceitar só `true` e `false`, falhar o arranque nos restantes, testar.

**INC-20 — Recusa por excesso de tentativas com texto fixo, sem `messageCode` — baixo — confirmado**
- Onde: `apps/api/src/platform/auth/credential-throttle.ts:62-65`.
- Descrição: contraria o ADR-0036; a guarda de INC-12 não o deteta.
- Recomendação: passar o texto para o catálogo, com os minutos como parâmetro.

### Lote 2

**INC-21 — Middlewares globais percorrem byte a byte corpos binários (anexos) antes da autenticação — alto — confirmado (iteração relida no código); impacto em memória e CPU plausível, não medido**
- Onde: `apps/api/src/platform/http/nul-byte.middleware.ts:24-25`; o mesmo padrão em `json-depth.middleware.ts:18`. Ordem: `main.ts:30` instala o `raw` (PDF, PNG, JPEG até 10 MiB) antes de `rejectNulBytes` (`main.ts:43`), por isso `req.body` é um `Buffer`.
- Descrição: `hasNulByte` faz `Object.entries(buffer)` e empilha chave e valor de cada byte: até cerca de 10 milhões de pares e 20 milhões de entradas. `json-depth` repete com `Object.values` e um tuplo por byte.
- Cenário: um cliente sem sessão envia um `POST` de 10 MiB com `Content-Type: image/png` para qualquer rota. O pedido bloqueia o event loop e pode esgotar a memória do processo. Um anexo legítimo grande paga o mesmo custo.
- Recomendação: ignorar `Buffer`/`ArrayBuffer.isView` nas duas travessias, com teste de regressão. O teste de integração `test/integration/http/app.ts:57` nem instala `rejectExcessiveNesting`, e o spec não cobre `Buffer`.

**INC-22 — Erros 500 do OAuth engolidos sem registo — médio — confirmado**
- Onde: `apps/api/src/platform/oauth/oauth.controller.ts:32-38`.
- Descrição: `sendOAuthError` responde `server_error` a qualquer erro que não seja `OAuthError`, sem `logger`. Os handlers usam `@Res` e apanham tudo, por isso o `ProblemDetailsFilter` nunca vê o erro.
- Cenário: falha da base de dados em `/oauth/token` dá 500 sem rasto no servidor.
- Recomendação: registar com `loggableError` antes de responder.

**INC-23 — `/oauth/revoke` devolve 200 quando a revogação falha — médio — confirmado**
- Onde: `apps/api/src/platform/oauth/oauth.controller.ts:162-167`.
- Descrição: o `catch` vazio apanha também falhas de base de dados.
- Cenário: o cliente julga o token revogado, mas o refresh token continua válido (até 90 dias), e nada fica registado.
- Recomendação: registar o erro e responder 503 (RFC 7009, 2.2.1). Um token inexistente continua a dar 200, porque o serviço não lança nesse caso.

**INC-24 — Mensagens de validação com `each: true` chegam em inglês e sem código — médio — confirmado**
- Onde: `apps/api/src/platform/http/validation-errors.ts:39`. Afeta `backup.controller.ts:33,39` (`IsIn`), `bills.controller.ts:57-58`, `refunds.controller.ts:34-35`, `imports.controller.ts:75`.
- Descrição: `isDefaultMessage` exige que a mensagem comece pelo nome do campo. O class-validator 0.14.4 antepõe `each value in ` (`ValidateBy.js:7`).
- Cenário: `lines: [[]]` devolve «each value in lines must be an object» como texto personalizado, com `fieldCodes: [null]` (contraria o ADR-0036).
- Recomendação: reconhecer os prefixos `each value in ` e `nested property `, acrescentar `isObject` e `nestedValidation` ao mapa, com testes.

**INC-25 — Limitador OAuth cresce sem limite quando nenhuma janela expirou — baixo — confirmado**
- Onde: `apps/api/src/platform/oauth/oauth-rate-limit.ts:40-45`.
- Descrição: `prune` só apaga janelas expiradas. Acima de `maxKeys`, o `Map` continua a crescer e cada chave nova faz uma varredura O(n). O teste «does not grow without bound» (`oauth-rate-limit.spec.ts:31-38`) só cobre o caso de janelas já expiradas.
- Recomendação: expulsar a entrada mais antiga quando o limite é atingido.

**INC-26 — Idioma em memória não é relido depois de um restauro — baixo — confirmado (a consequência depende de o backup ter outro idioma)**
- Onde: `apps/api/src/platform/maintenance/maintenance.module.ts:15`.
- Descrição: no fim do restauro só corre `renewConnections`. `setActiveLocale` a partir da base só corre no arranque (`instance.service.ts:41-45`), no primeiro registo e na troca manual.
- Cenário: a API continua a gerar textos no idioma anterior, enquanto `GET /instance` anuncia o do backup.
- Recomendação: reler o idioma no `onCleared`.

**INC-27 — Bandeira de manutenção falha em aberto em qualquer erro de leitura — baixo — confirmado (código); cenário plausível**
- Onde: `apps/api/src/platform/maintenance/maintenance.service.ts:48-50`.
- Descrição: `ENOENT`, `EACCES` e JSON inválido dão todos `null`, sem registo. `restore-full.sh:25` escreve a bandeira sem rename atómico.
- Cenário: um problema de permissões no volume deixa a API a aceitar escritas durante um restauro.
- Recomendação: só `ENOENT` significa «sem manutenção»; nos outros casos, manter o bloqueio e registar.

**INC-28 — `lostDatabase` engole o erro de leitura do volume — baixo — confirmado**
- Onde: `apps/api/src/platform/instance/instance.service.ts:93-95`.
- Cenário: o registo da primeira conta fica fechado com mensagem de recuperação, e o log não mostra a causa.
- Recomendação: registar o código do erro.

**INC-29 — Auditoria das definições da instância é pobre — baixo — confirmado**
- Onde: `apps/api/src/platform/instance/instance.service.ts:143-153` (e `114-124`).
- Descrição: `instance.language_changed` não guarda o idioma anterior nem o novo. `entityType: 'Instance'` leva como `entityId` o `householdId`.
- Recomendação: registar os valores em `reason` e usar um identificador coerente da instância.

**INC-30 — Comentário sobre CSRF na decisão OAuth é falso — baixo — confirmado**
- Onde: `apps/api/src/platform/oauth/oauth.controller.ts:120`.
- Descrição: diz «A JSON body only», mas o parser `urlencoded` é global (`main.ts:28`). A proteção real é o `sameOriginGuard` e o cookie.
- Recomendação: corrigir o comentário, ou recusar `Content-Type` que não seja JSON.

**INC-31 — Asserção vazia no teste do 413 — baixo — confirmado**
- Onde: `apps/api/src/platform/http/problem-details-413.spec.ts:15`.
- Descrição: `not.toContain('too large'.toUpperCase())` procura «TOO LARGE», que nunca apareceria. O teste passa mesmo que a mensagem interna seja devolvida.
- Recomendação: afirmar `not.toContain('too large')` e verificar o corpo esperado.

**INC-32 — Guarda de chaves de validação só vê o prefixo `VALIDATION_` — baixo — confirmado**
- Onde: `apps/api/src/platform/http/validation-catalog-codes.spec.ts:24`.
- Descrição: `catalogCodeOf` aceita qualquer chave em maiúsculas. Uma chave inexistente sem esse prefixo chegaria ao utilizador como texto cru. Hoje não há nenhuma assim com `message: '...'`.
- Recomendação: alargar a expressão regular a `message: '[A-Z][A-Z0-9_]+'`.

**INC-33 — Teste repõe `MAINTENANCE_FILE` como a string «undefined» — baixo — confirmado**
- Onde: `apps/api/src/platform/maintenance/renewal.spec.ts:44` (diretórios temporários, linha 13).
- Descrição: atribuir `undefined` a `process.env` grava «undefined», que contamina os testes seguintes do mesmo worker. Os diretórios temporários também não são apagados.
- Recomendação: `vi.stubEnv`/`unstubAllEnvs` e limpar os diretórios.

**INC-34 — Arranjo do filtro de problemas duplicado em vários specs — baixo — confirmado**
- Onde: `apps/api/src/platform/http/problem-details.code.spec.ts:6-12`.
- Descrição: o mesmo `render`/`answer` repete-se nos specs `problem-details*` e em `validation-errors.spec.ts`.
- Recomendação: extrair um helper de teste.

### Lote 3

**INC-35 — Revogação de concessões OAuth sem auditoria e fora da transação — médio — confirmado**
- Onde: `apps/api/src/platform/cli/api-token.ts:82-83`.
- Descrição: o `oAuthGrant.updateMany` corre antes e fora da `$transaction`. Se não houver sessões ativas, devolve 0 sem evento de auditoria.
- Cenário: o proprietário revoga um cliente OAuth cuja sessão expirou; o comando diz «Credenciais revogadas: 0.», a concessão fica revogada e não fica rasto. Se a falha for posterior, as concessões ficam revogadas e as sessões ativas.
- Recomendação: tudo na mesma transação, auditar as concessões e incluí-las na contagem.

**INC-36 — Auditoria da revogação pode ir para o household errado — baixo — confirmado**
- Onde: `apps/api/src/platform/cli/api-token.ts:72-75` (comparar com 29 e 50).
- Descrição: a emissão usa a primeira pertença ativa e grava `apiHouseholdId`. A revogação usa a primeira pertença de sempre, mesmo revogada.
- Cenário: um utilizador saiu do household A e está no B; o evento `api_token.revoked` fica em A.
- Recomendação: auditar cada sessão no seu `apiHouseholdId`.

**INC-37 — Testes da marca de ensaio passam por qualquer falha — baixo — confirmado**
- Onde: `apps/backup-agent/src/rehearsal-scripts.spec.ts:69-81` (também `138-147`).
- Descrição: os dois primeiros só verificam `status != 0` e que a marca se mantém.
- Cenário: o script falha antes de chegar a `initdb` ou `pg_restore` (ferramenta ou variável em falta) e os testes ficam verdes sem exercitar o caso.
- Recomendação: verificar na saída a mensagem da falha provocada, ou um registo de que o stub foi chamado.

**INC-38 — `listBackups` transforma qualquer erro de leitura em lista vazia — baixo — confirmado (código); cenário plausível**
- Onde: `apps/backup-agent/src/backups.ts:48-53` (`server.ts:77-92`; `jobs.ts:197-199`).
- Cenário: EACCES ou EIO no destino fazem `GET /v1/backups` responder 200 com `[]`, como se não houvesse cópias. `damagedOriginals` passa também a devolver 0.
- Recomendação: só tratar ENOENT como vazio; propagar o resto.

**INC-39 — `sizeBytes` não conta `migrations.txt` — baixo — confirmado**
- Onde: `apps/backup-agent/src/backups.ts:43-67` (fixado em `backups.spec.ts:151`).
- Descrição: o tamanho mostrado fica abaixo do real nos conjuntos `meta=2`.
- Recomendação: somar o ficheiro quando existe.

**INC-40 — `renewConnections` pode declarar tempo esgotado com o pool saudável — baixo — plausível**
- Onde: `apps/api/src/platform/prisma/prisma.service.ts:44-53`.
- Descrição: se a primeira ronda limpa acabar já depois do prazo, a segunda arranca com temporizador de 0 ms, que vence as consultas e lança `DB_RECONNECT_TIMEOUT`.
- Recomendação: dar uma margem mínima à ronda de confirmação.

**INC-41 — Eventos `query` configurados sem subscritor — baixo — confirmado**
- Onde: `apps/api/src/platform/prisma/prisma.service.ts:16`.
- Descrição: em `development` pede `emit: 'event'` para `query`, mas não há nenhum `$on(` em `apps/api/src`. Configuração morta.
- Recomendação: remover.

**INC-42 — Repetição após falha pode esconder o erro original — baixo — plausível**
- Onde: `apps/api/src/shared/idempotent-write.ts:20-25`.
- Cenário: se `write` falhar porque a base caiu e o `replay` seguinte também falhar, propaga-se o erro do `replay` e perde-se a causa.
- Recomendação: proteger o segundo `replay` e relançar o erro original, mantendo a recusa intencional por dados diferentes.

**INC-43 — «Hoje do household» duplicado — baixo — confirmado**
- Onde: `apps/api/src/modules/finance/contracts/contract-audit.service.ts:519-522` (versão partilhada em `apps/api/src/shared/household-today.ts:15-18`).
- Recomendação: usar `householdToday` com `formatIso`.

**INC-44 — `transferLegs` sem teste unitário direto — baixo — confirmado (ausência de spec; cobertura indireta não medida)**
- Onde: `apps/api/src/shared/transfer-legs.ts:15-26`.
- Descrição: nenhum spec o importa. Os casos delicados (comissão igual ao capital, pernas de contrapartida em câmbio, contas com o mesmo nome) dependem dos consumidores.
- Recomendação: spec de tabela, com permutação da ordem das linhas.

**INC-45 — Teste de bloqueio de login depende do teste anterior — baixo — confirmado**
- Onde: `apps/api/test/integration/http/login-lockout-http.itest.ts:55-60`.
- Descrição: o segundo caso usa o `victim` trancado pelo primeiro (documentado no ficheiro).
- Cenário: correr só esse teste, ou reordenar, faz falhar.
- Recomendação: preparar o bloqueio no próprio teste, ou juntar os dois.

## O que continua por ler (não coberto por este incremento)

Este incremento não fecha o review. Continuam por ler por inteiro:

- **Finanças, domínio fora dos guardas:** contratos, faturas, cartões, calendário, investimentos, categorização, benefícios, fornecedores, `price-tracking`, `game-deals` (exceto o domínio de elegibilidade). Os ficheiros `three-level-audit.ts`, `contract-terms.ts`, `lock-in.ts`, `consumption-series.ts`, `benefit-expiry.ts`, `benefit-top-up-matching.ts`, `divergence-context.ts`, `subject-scope.ts`, `refund-reads.ts`, `annual-report.ts`, `export-csv.ts`, `calendar/events.ts`, `occurrences.ts`, `qr-fiscal.ts` estão na lista do dia 1 como «não lidos».
- **Migrations** (`apps/api/prisma/migrations`, dez ficheiros) e os `.prisma` fora de finanças: só por pesquisa.
- **Scripts de backup e restauro em `deploy/scripts`** (`backup.sh`, `restore-live.sh`, `restore-isolated.sh`, `lib.sh`, `recover.sh`): só por pesquisa no dia 2.
- **Frontend (`apps/web`, 348 ficheiros):** o dia 3 cobriu lotes do frontend, mas nem todos os ficheiros estão na lista declarada; as specs E2E ficaram no dia 4.
- **Specs e testes de integração de finanças e de plataforma:** a maior parte lida só por título ou excerto (dias 1 e 1b).
- **ADR não lidos por inteiro:** 0010, 0012, 0015, 0017, 0023, 0024, 0036, 0039, 0047 (dia 1); 0053 e 0036 citados por achados.
- **`pnpm-lock.yaml`:** análise de dependências não feita.

Ou seja: os 126 ficheiros que nenhum dia tinha nomeado estão agora lidos. A parte maior
do código de finanças fora dos guardas, as migrations, os scripts de restauro e o
frontend por completo continuam sem leitura integral neste relatório. Um incremento
futuro terá de tratar essas áreas, lote a lote.

## Verificação do top 10

O top 10 de `00-relatorio.md` não foi alterado por este incremento. O achado alto INC-21
(corpos binários percorridos byte a byte antes da autenticação) é candidato a entrar no top 10.
Essa decisão fica para o proprietário; não a tomei.

## Limitações desta execução

- Nada foi executado: nenhum teste, nenhuma suite, nenhum script do repositório. Os
  achados sobre comportamento (INC-10, INC-11, INC-21) foram confirmados por leitura e,
  em dois casos, por um script mínimo de Nest no scratchpad, apagado a seguir.
- A contagem «lido por inteiro» vem da declaração de cada subagente; a sessão principal
  não tem forma de provar a leitura integral além da declaração e de reler os
  achados altos (INC-21, relido no código).
- Os subagentes não receberam os temas dos achados anteriores, só os identificadores,
  por isso uma sobreposição com achados antigos é possível. Não foi verificada.
