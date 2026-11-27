# QA-001 — Auditoria de Segurança (área: security)

Auditor independente, postura adversarial. Commit auditado: `71db752` (branch
`docs/qa-001-deep-audit`; `HEAD` avançou para `448fed1`, só documentação, sem
alteração de código). Versão `0.4.0-alpha.0`.

## 1. Ambiente usado

- PostgreSQL 17 (`postgres:17-alpine`) próprio, contentor
  `home-erp-qa-security-pg`, porta `127.0.0.1:5441`, múltiplas bases
  descartáveis (`sec*`), todas removidas no fim.
- API: `node dist/main.js` compilado do próprio commit, portas `3341`–`3355`
  (uma por cenário, todas paradas no fim), `SESSION_SECRET` sintético,
  `STORAGE_DIR` na minha pasta.
- Para a verificação adversarial do limite de login: contentor `nginx:1.28-alpine`
  (`home-erp-qa-security-nginx`), com o `deploy/nginx.conf` e
  `deploy/security-headers.conf` reais do repositório (só o `proxy_pass` apontado
  para a minha API via `host.docker.internal`), `TRUST_PROXY=loopback,uniquelocal`
  como em `compose.prod.yaml`. Removido no fim.
- Para a higiene da imagem: inspecionei a imagem **já construída por outro
  processo**, `home-erp-local-qa:api-0.4.0-alpha.0` (não construí nem fiz pull de
  nada), com um contentor descartável `home-erp-qa-security-inspect`, removido no
  fim.
- `scripts/lib/client.mjs` (cookie jar) reutilizado tal como fornecido.
- Todo o código de teste é meu, em `$SP/agents/security/harness/`. Sementes:
  `seed=20261126` no teste do `proxy-addr`; os geradores de email/nome usam
  `Date.now()` + contador — não há aleatoriedade sem registo nos resultados
  reportados (cada corrida regista o próprio output).

Comandos principais (ver `harness/*.mjs` e `harness/*.sh` para o resto):

```
$SP/bin/qa-pg.sh up security 5441
harness/start-api.sh <nome> <porta> <base> [env...]
harness/run-matrix.sh [base]                      # matriz completa
node harness/rate-limit-adversarial.mjs <nginx> <api-direta>
node harness/rate-limit-other-endpoints.mjs <api>
node harness/session-lifecycle.mjs <api>
node harness/csrf-headers-injection.mjs <api>
node harness/invite-reset-race.mjs <api>
node harness/proxy-addr-check.mjs
node harness/gzip-crash-v3.mjs <api> [path]
repro/SEC-001.mjs <api>     repro/SEC-002.mjs <api>
```

## 2. Inventário de rotas e cobertura da matriz

- Decoradores `@Get/@Post/@Patch/@Put/@Delete` em `apps/api/src/**/*.controller.ts`:
  **155**. Operações em `/api/docs-json`: **155**. Coincidem exatamente — nada
  fica fora do Swagger (dev), nada no Swagger que não exista no código.
- `harness/routes.mjs` tem uma especificação por operação (160 variantes, porque
  algumas operações têm duas formas de payload testadas). `harness/matrix.mjs`
  corre, para cada rota não-pública: anónimo, sessão revogada, `VIEWER`,
  **outro household** (com os IDs do household A), membro completo nas rotas de
  administrador, e o "legítimo" (prova que o payload é válido).
- **153/160 especificações e 149/155 operações distintas provadas com payload
  válido (2xx) pelo ator legítimo** (96%). As 6 por provar são: `logout`,
  `password`, `password-reset` (deliberadamente fora do laço automático —
  sessão/token de uso único, testadas manualmente na secção 4); `register` (o
  convite de teste foi consumido por uma tentativa anterior — convite de uso
  único, comportamento correto); `bills/{id}/variance` (o fixture gera duas
  faturas de fornecedores diferentes; o próprio serviço recusa comparar
  faturas de fornecedores/moedas diferentes — **limitação do fixture, não da
  aplicação**: o ator legítimo recebe o mesmo 400); `system/version` (sem
  `SYSTEM_INFO_TOKEN` configurado nesta corrida; testado à parte na secção 4
  com o token configurado).
- **Substituição de IDs aninhados** (IDOR/BOLA): cada marcador `$ref` de cada
  rota foi trocado, isoladamente, por um recurso de **outro household**, dentro
  do caminho, da query E dentro do corpo (incluindo `linkToTransactionId`,
  `purchaseTransactionId`, `recordId`, `reversalOfTransactionId`,
  `paymentFromAccountId`, `holderPersonId`, `responsiblePersonId`,
  `institutionId`, `feeCategoryId`, `statementId`, etc.) — **168 casos**. 144
  foram recusados (400/403/404); 5 não puderam ser construídos (limitação do
  fixture, nunca chegaram a pedir nada); os restantes foram inspecionados um a
  um (ver secção 5).
- **Oráculo independente de isolamento**: depois de toda a matriz correr, uma
  consulta SQL própria (não copiada da aplicação) reconstrói o household de
  **65 relações de chave estrangeira** a partir da própria base de dados
  (incluindo tabelas sem `householdId` próprio: `postings`→transação,
  `card_statements`→cartão, `installments`→plano, `expected_charges`→regra,
  `bill_lines`→fatura, `imported_records`→lote, `budget_lines`→orçamento,
  `transaction_revisions`, `reconciliation_matches`,
  `calendar_event_overrides`, `attachments`, e os `subjectId` polimórficos de
  `review_items`). **Zero inconsistências em 65 relações** depois de toda a
  atividade da matriz, dos ataques e das duas households adicionais (uma criada
  por convite, duas por registo aberto).

## 3. Tabela de cobertura

| Cenário | Estado | Evidência |
| --- | --- | --- |
| Inventário completo de rotas (controllers = docs-json) | PASSOU | 155=155, secção 2 |
| Matriz anónimo/revogado/VIEWER/outro-household/admin em 155 rotas | PASSOU | `matrix-summary.json`, 0 problemas reais (ver secção 5 para os 2 falsos positivos explicados) |
| IDOR/BOLA em ID no caminho, na query e no corpo (168 casos aninhados) | PASSOU | `matrix-nested.json`; oráculo de 65 relações = 0 violações |
| Isolamento entre 2+ households por convite E por registo aberto | PASSOU | `HHA` via admin+convites, `HHB`/`HHC` via registo aberto |
| Sessão expirada (absoluta) | PASSOU | `session-lifecycle.txt`: 401 |
| Sessão expirada por inatividade (idle) | PASSOU | `session-lifecycle.txt`: 401 |
| Sessão revogada ainda não expirada | PASSOU | `session-lifecycle.txt`: 401 |
| Mudança de password: revoga as OUTRAS sessões, roda o token desta | PASSOU | `session-lifecycle.txt` |
| Recuperação de password: link de uso único, corrida de 15 simultâneos | PASSOU | `invite-reset-race.txt`: 1/15 |
| Convite: uso único, corrida de 15 registos simultâneos | PASSOU | `invite-reset-race.txt`: 1/15, 1 membro criado |
| Limite de login: cabeçalhos falsificados (XFF, X-Real-IP, Forwarded, IPv4-mapeado-IPv6) através de um nginx real (`deploy/nginx.conf`) | PASSOU | `rate-limit-adversarial.txt` A–C |
| Limite de login: rajada concorrente (60 simultâneos) através do nginx | PASSOU | `rate-limit-adversarial.txt` D–E |
| Limite de login: variações de maiúsculas/espaço/Unicode no caminho e no email | PASSOU/PARCIAL | `rate-limit-adversarial.txt` F–G; ver nota na secção 4 |
| Outros pontos que verificam password (confirmação de restauro, mudar password, convites, recuperação): contagem síncrona sob concorrência | PASSOU | `rate-limit-other-endpoints.txt`: ≤8 em todos, mesmo com 20–40 simultâneos |
| Crescimento de memória do limitador | PARCIAL | revisão de código: `maxKeys=5000` por sub-limitador (contas e endereços), dois sub-limitadores; limite rígido confirmado por leitura, não medido ao vivo (sem endpoint de instrumentação) |
| CSRF: Origin cross-site, Origin null | PASSOU | `csrf-headers-injection.txt` |
| CSRF: mesma origem passa | PASSOU | idem |
| CSRF: combinação sintética Origin-permitido + Sec-Fetch-Site cross-site | NÃO É DEFEITO | ver secção 5 (corresponde ao desenho documentado no ADR-0020) |
| SQL injection em `$queryRaw`/`$executeRaw` | PASSOU | zero `queryRawUnsafe`/`executeRawUnsafe`; todos os `$queryRaw` usam `${}` parametrizado (revisão de 23 ficheiros + testes vivos com payloads SQLi em `search`/nomes) |
| Mass assignment (campos desconhecidos) | PASSOU | `forbidNonWhitelisted` → 400 |
| Prototype pollution via `__proto__` no corpo JSON | PASSOU | `Object.prototype` não alterado |
| Números exóticos (Infinity, NaN, notação exponencial, negativo, gigante, vírgula, array) | PASSOU | todos 400 |
| Byte NUL em campo de texto livre | **FALHOU** | SEC-002 |
| Erro genérico em produção (sem stack trace) | PASSOU | `detail:"Ocorreu um erro inesperado."` mesmo para o SEC-002 |
| Swagger desativado em produção | PASSOU | `/api/docs` e `/api/docs-json` → 404 |
| `/system/version`: sem token, token errado, token certo | PASSOU | 401/401/200 em modo produção |
| Cookie de sessão em produção: `HttpOnly`, `Secure`, `SameSite=Lax` | PASSOU | `Set-Cookie` capturado |
| `X-Powered-By` ausente | PASSOU | cabeçalho ausente |
| CSV: injeção de fórmula | PASSOU (revisão) | `safeCell()` prefixa `'`; não exercitado ao vivo por falta de tempo, ver secção 8 |
| `Content-Disposition` com nome vindo do utilizador | NÃO APLICÁVEL | nome do ficheiro é um literal fixo no código, nunca depende do pedido |
| XSS: `dangerouslySetInnerHTML` no frontend | PASSOU (revisão estática) | zero ocorrências em `apps/web/src` |
| XSS: `href` a partir de dados do utilizador | PASSOU (revisão estática) | as 2 únicas ocorrências de `href={...}` são links de exportação fixos |
| Dependências de produção: triagem das 1 crítica + 8 altas | PASSOU (análise + 1 reprodução ao vivo) | secção 7 |
| Imagem de produção: dependências de desenvolvimento embarcadas | **FALHOU** | SEC-003 |
| `deploy/` — I11 (superfície mínima) | PASSOU (leitura) | API sem `ports:` publicado; só o `nginx` do contentor `web` é publicado |
| `deploy/` — I12 (contentores sem privilégios) | PARCIAL | ver SEC-004 (falta `mem_limit`/`pids_limit` em `api`/`web`) |
| `deploy/` — I15 (fail-closed) | PASSOU (leitura) | `SESSION_SECRET` obrigatório e validado no arranque; `SYSTEM_INFO_TOKEN` ausente ⇒ 404 |
| DoS não autenticado via `body-parser` (gzip + bytes finais) | **FALHOU — P0** | SEC-001 |

## 4. Verificação adversarial do P0 de limite de login (mandato explícito)

Testado através de um nginx real com `deploy/nginx.conf`/`security-headers.conf`
tal como estão, `TRUST_PROXY=loopback,uniquelocal` como em produção:

- `X-Forwarded-For` falsificado (40 pedidos sequenciais, IPs diferentes a cada
  um): **29 avaliados** de 40 — nunca mais de 30 por endereço, porque o nginx
  **substitui** (não acrescenta) o cabeçalho pelo endereço real, exatamente
  como documentado em `20-mitigacao-login-0.3.0.md`.
- `X-Real-IP` e `Forwarded` falsificados: **0 avaliados** (o endereço real já
  tinha esgotado o limite de 30 no teste anterior — a prova mais forte
  possível: nenhum cabeçalho diferente libertou mais tentativas).
- `::ffff:<IPv4 falso>` (IPv4-mapeado-IPv6): **0 avaliados**, mesma razão.
- Rajada de 60 pedidos **simultâneos** para a mesma (conta, endereço): **0
  avaliados** (acima do limite de 8 por conta — a contagem síncrona, antes de
  qualquer `await`, impede que pedidos em paralelo passem todos).
- Rajada de 60 simultâneos, 60 emails diferentes, mesmo endereço: **0
  avaliados** (acima do limite de 30 por endereço).
- `/api/v1/Auth/Login` (maiúsculas), `/api/v1/auth/login/` (barra final):
  continuam a cair no MESMO limite (429) — não abrem um balde novo.
- `/api/v1/%61uth/login`, `//api/v1/auth/login`: 404 — nem chegam à rota, não
  são uma forma de contornar nada.
- Os **outros pontos que verificam password** — `POST /auth/invites/preview`,
  `POST /auth/password-reset`, `POST /auth/password` e **a confirmação de
  password do restauro de backup** (`BackupController.restore` →
  `AuthService.confirmPassword`) — foram todos testados com 20–40 pedidos
  **verdadeiramente simultâneos** (`Promise.all`) contra a mesma (conta,
  endereço): nenhum excedeu 8 avaliados.

**Conclusão: a correção documentada em ADR-0020/`20-mitigacao-login-0.3.0.md`
mantém-se, verificada de forma adversarial neste commit, incluindo pelos
vetores que o proprietário descreveu (cabeçalhos falsificados, concorrência,
IPv4-mapeado) e por dois vetores adicionais meus (maiúsculas/barra final no
caminho; os outros três endpoints que verificam password).** Não encontrei
forma de contornar os limites de 8/30.

Nota sobre email (variantes F): maiúsculas/minúsculas e espaços colapsam para
a MESMA chave de limite (o serviço normaliza com `.trim().toLowerCase()` antes
de montar a chave) — confirmado corretamente. Um espaço em branco Unicode
(`​`) ou um byte NUL anexado ao email **não** são removidos por `trim()`
e passam a ser, em si, uma "conta" diferente para efeitos de limite — isto não
é um bypass do limite de uma conta real (a verificação de password continua
em tempo constante com o hash fictício, e normalização diferente da que o
login usa não corresponde a nenhuma conta real), por isso não o registo como
defeito, só como observação.

## 5. Falsos positivos da matriz, explicados (para que não sejam mal-lidos)

1. **`GET /bills/{id}/variance` recusado com 400 para o `VIEWER`.** A mesma
   query, com o MESMO ator "legítimo" (membro completo), recebe também 400
   (`"Só se comparam faturas do mesmo fornecedor e na mesma moeda."`) — porque
   o meu fixture gera a fatura "atual" e a "anterior" com fornecedores
   diferentes. Não é uma falha de autorização; é uma limitação do meu
   gerador de dados. Confirmado nos dois casos `legit` e `viewer` do mesmo
   `matrix-rows.json`.
2. **`POST /imports/{id}/confirm` "aceitou" um `recordId`/`linkToTransactionId`
   doutro household com HTTP 201.** Ao inspecionar o corpo da resposta
   (`{"imported":0,"skipped":1,"errors":[]}`), nada foi importado: o serviço
   filtra o registo por `{id: recordId, batchId}` (o `batchId` do PRÓPRIO
   household do ator), por isso um `recordId` de outro household nunca é
   encontrado — fica `skipped`. **Não há fuga nem escrita cruzada entre
   households.** O que descobri de real aqui é um efeito colateral sem relação
   com isolamento: `imports.service.ts#confirm()` marca SEMPRE o lote (o
   PRÓPRIO, do ator) como `CONFIRMED`/`confirmedAt` e grava um evento de
   auditoria `import.confirmed`, mesmo quando a única seleção enviada não
   importou nada (porque o `recordId` era inválido/estranho). É um defeito de
   negócio menor, não de segurança — não abro nenhum `SEC-` para isto por
   estar fora do âmbito desta área (isolamento), mas fica registado para quem
   auditar `imports`.

## 6. Achados

---

**SEC-001 | Título:** Negação de serviço não autenticada mata o processo da
API (corpo `gzip` com bytes finais após o `body-parser` 2.3.0)
**Gravidade:** P0 (classificação de impacto: disponibilidade total, não
confidencialidade/integridade — ver nota de classificação abaixo)
**Área:** security (dependências de produção / `body-parser`)
**Commit:** 71db752
**Ambiente:** API própria (`node dist/main.js`), base de dados vazia,
portas `3341`–`3355` (reproduzido em várias instâncias descartáveis)
**Pré-condições:** nenhuma — não é preciso conta nem sessão
**Dados sintéticos:** nenhum necessário
**Seed:** n/a (determinístico: o mesmo pedido byte a byte reproduz sempre)
**Passos exatos:**
1. Abrir uma ligação TCP ao `/api/v1/<qualquer-caminho>`.
2. Enviar `POST ... Content-Encoding: gzip` com um corpo = (frame `gzip`
   válido de `{}`) + 4 bytes `0x00` + mais dados, em escritas TCP separadas
   (não numa só `write`), com `Connection: keep-alive`.
3. Esperar a resposta (chega 404, porque o caminho de exemplo não existe —
   irrelevante) e aguardar ~1 segundo.
**Esperado:** 400 (corpo inválido) ou 404, e a API continua a responder a
pedidos seguintes.
**Observado:** a API responde ao pedido (404, o caminho usado não existe) e o
PROCESSO MORRE a seguir: `Unhandled 'error' event ... Z_DATA_ERROR:
incorrect header check` do `Gunzip`, não apanhado em lado nenhum. Confirmado
**11 de 11** execuções em instâncias limpas (10 na descoberta + 1 na
verificação final do script de reprodução).
**Evidência:** `evidence/SEC-001-direct.txt` (10/10), `evidence/
SEC-001-crash-log.txt` (stack trace sem segredos), `evidence/gzip-crash*.txt`
(tentativas anteriores que NÃO reproduziram, até encontrar a forma exata do
gatilho — preenchimento NUL + escrita em partes separadas; registo honesto do
processo de descoberta).
**Pedido/resposta sanitizados:** pedido = `POST /api/v1/any-path` com
`Content-Encoding: gzip`, corpo binário (ver `repro/SEC-001.mjs`); resposta =
nenhuma (a ligação morre); `/health/live` e `/api/v1/maintenance` deixam de
responder a seguir.
**Logs relevantes:** `Unhandled 'error' event` + `Z_DATA_ERROR` do módulo
`zlib`, sem passwords/tokens.
**Impacto funcional:** indisponibilidade total do ERP (toda a família, todos
os módulos) até o `docker compose`/`systemd` reiniciar o contentor; repetível
indefinidamente com ~1 pedido por segundo.
**Impacto financeiro/segurança:** nenhuma perda nem exposição de dados — é
pura disponibilidade. Não encontrei forma de o combinar com leitura/escrita.
**Frequência:** 11 de 11 execuções (100%).
**Regra/ADR:** não há ADR específico; viola o espírito de I15 (fail-closed ≠
cair o processo) e o contrato implícito de disponibilidade de um sistema
doméstico com dados financeiros/médicos.
**Recomendação:** atualizar `body-parser` para ≥2.4.0 (ou ≥1.20.9 na linha
1.x) — correção publicada para `GHSA-27r3-jxmh-p828`. É dependência transitiva
(`@nestjs/platform-express`→`express`→`body-parser`); pode exigir
`pnpm.overrides` até a cadeia publicar a versão corrigida. Isto é uma decisão
de dependências — fora do que esta fase (só auditoria) pode decidir.
**Teste de regressão proposto:** `repro/SEC-001.mjs <base>` — correr contra
qualquer build antes de o considerar corrigido; exit 1 enquanto o defeito
existir.
**Estado:** Confirmado e reproduzido.

**Nota sobre a classificação P0:** a lista de critérios P0 do mandato lista
"fuga ou perda de dados; falha de isolamento; bypass de autenticação grave;
corrupção financeira; restauro inseguro; operação irreversível". Este achado
não encaixa literalmente em nenhum desses — é disponibilidade pura, sem
exposição nem corrupção. Escolhi P0 porque: (a) não exige autenticação; (b) é
100% reprodutível com um único pedido; (c) tira o ERP do ar por completo,
indefinidamente, para toda a família; (d) o próprio proprietário classificou
como P0 um problema de disponibilidade/limite de login na documentação
existente. Se a gravidade rigorosa for P1 ("função essencial inutilizável")
em vez de P0, a decisão é do proprietário — reporto os factos e a dúvida
explicitamente, como pede a honestidade exigida.

---

**SEC-002 | Título:** Um byte NUL num campo de texto livre derruba o pedido
com 500; em desenvolvimento expõe caminho absoluto do servidor, excerto de
código-fonte e o erro bruto do PostgreSQL
**Gravidade:** P2
**Área:** security (validação de entrada / tratamento de erros)
**Commit:** 71db752
**Ambiente:** API própria, modo `development` e modo `production`
(`NODE_ENV=production`), bases de dados vazias
**Pré-condições:** sessão com permissão de escrita (qualquer `MEMBER`/`OWNER`;
não testei se um campo acessível a `VIEWER`, como o nome do perfil, sofre o
mesmo problema — ver "o que não testei")
**Dados sintéticos:** conta de teste, categoria por omissão
**Seed:** n/a
**Passos exatos:**
1. Autenticar.
2. `POST /api/v1/transactions/expense` com `description: "with\u0000null"`
   (e os restantes campos válidos).
**Esperado:** 400 "Pedido inválido" (texto rejeitado na validação) ou, no
mínimo, uma mensagem de erro de negócio controlada.
**Observado:** 500. Em desenvolvimento, o campo `detail` da resposta devolve
o caminho absoluto `/Users/.../apps/api/dist/ledger/ledger.service.js:29:38`,
um excerto do código à volta dessa linha, e o erro bruto do driver:
`PostgresError { code: "22021", message: "invalid byte sequence for encoding
\"UTF8\": 0x00" ... }`. Em produção, a resposta é
`{"detail":"Ocorreu um erro inesperado."}` — genérica, sem caminho nem SQL
(invariante I7 cumprido em produção).
**Evidência:** `evidence/SEC-null-byte-dev.txt` (resposta completa em
desenvolvimento), ver também a saída do `repro/SEC-002.mjs`.
**Pedido/resposta sanitizados:** ver acima; nenhuma password, token ou cookie
no corpo da resposta.
**Logs relevantes:** `unhandled_error` com `error`/`stack` do Prisma — sem
dados proibidos pelo I6 (o conteúdo é a query SQL truncada e o código de erro
do Postgres, não o texto da transação em si neste caso).
**Impacto funcional:** qualquer utilizador com permissão de escrita (não só
um atacante) pode, sem querer ou de propósito, provocar um 500 em qualquer
formulário com texto livre que acabe na base de dados (`description`,
`notes`, `merchantName`, nome de pessoa/fornecedor/categoria, etc.) — um erro
de colagem de um PDF com um carácter de controlo é suficiente.
**Impacto financeiro/segurança:** nenhuma perda de dados (a transação não é
criada; nada fica inconsistente). Em desenvolvimento, exposição de caminho de
ficheiro do servidor e estrutura interna — risco de informação, não de dados
privados.
**Frequência:** 100% (determinístico).
**Regra/ADR:** não há ADR específico; é uma lacuna de validação de entrada,
não cobre explicitamente nenhum invariante da constituição (I7 continua
cumprido em produção).
**Recomendação:** rejeitar bytes NUL (e outros caracteres de controlo C0 fora
de tab/newline) na validação de entrada partilhada, de forma central (por
exemplo um `@Matches` ou transformador comum aos campos de texto livre), em
vez de deixar o Postgres ser a última linha de defesa.
**Teste de regressão proposto:** `repro/SEC-002.mjs <base>` — base de dados
vazia; exit 1 enquanto o defeito existir.
**Estado:** Confirmado e reproduzido.

---

**SEC-003 | Título:** A imagem Docker de produção da API embarca toda a árvore
de dependências de desenvolvimento (~467 MB: `vitest`, `eslint`,
`typescript`, o CLI do `prisma`, `webpack`, binários `esbuild` multi-arquitetura,
`jsdom`, `swagger-ui-dist`, `caniuse-lite`, `effect`), porque um passo de
`pnpm prune --prod` falha silenciosamente
**Gravidade:** P2
**Área:** security (`deploy/Dockerfile.api`, higiene de dependências)
**Commit:** 71db752
**Ambiente:** imagem já construída `home-erp-local-qa:api-0.4.0-alpha.0`
(não construída por mim — só inspecionada)
**Pré-condições:** nenhuma
**Dados sintéticos:** n/a
**Seed:** n/a
**Passos exatos:**
1. `docker run --rm --entrypoint sh home-erp-local-qa:api-0.4.0-alpha.0 -c
   'du -sh /app/node_modules; du -sh /app/node_modules/.pnpm/*'`.
**Esperado:** `node_modules` só com dependências de produção de
`@home-erp/api` (tipicamente dezenas de MB para uma API NestJS+Prisma).
**Observado:** `/app/node_modules` tem **467 MB**; `/app/node_modules/.pnpm`
contém, entre outros, `prisma@6.19.3` (66 MB, o CLI inteiro), `@prisma+client`
(97 MB — note-se que ISTO é necessário em runtime, não é o problema),
`@prisma+engines` (34 MB — idem, motor do Prisma, necessário), `effect`
(34 MB — só usado pelo CLI do Prisma, `@prisma/config`, nunca pelo
`@prisma/client` em runtime), `typescript` (23 MB), `swagger-ui-dist`
(12 MB — morto em produção, o Swagger está desativado), `webpack` (7,8 MB,
ferramenta de build), `eslint` (4 MB), `jsdom` (8,6 MB, só para testes tipo
browser), dois binários `esbuild` de arquiteturas diferentes (19 MB juntos),
`caniuse-lite` (4,3 MB, dados de build do frontend). `typescript` e `eslint`
estão mesmo acessíveis por `require.resolve()` a partir de `/app/node_modules`
(hoisted na raiz do workspace). Causa: `deploy/Dockerfile.api` tem
`RUN pnpm ... && pnpm prune --prod --filter @home-erp/api... 2>/dev/null ||
true` — o `|| true` engole qualquer falha do `prune`, e a build continua como
se tivesse sido bem sucedida.
**Evidência:** comandos e saída na transcrição desta sessão (não guardados em
ficheiro — comando repetível, ver "Passos exatos").
**Pedido/resposta sanitizados:** n/a (inspeção de imagem, não HTTP).
**Logs relevantes:** n/a.
**Impacto funcional:** nenhum em runtime observado — a aplicação funciona
normalmente; não encontrei nenhum caminho HTTP que chegue a `eslint`,
`webpack`, `vitest`, `typescript` ou `effect` a partir de um pedido (ver
triagem de dependências, secção 7).
**Impacto financeiro/segurança:** superfície de ataque e de scanners de
vulnerabilidade (CVE noise) maior do que o necessário; imagem maior
(download/armazenamento); inclui código com um advisório "high" publicado
(`effect`, `GHSA-7589-6fvf-x4pw`) que, apesar de não alcançável por um
pedido HTTP, está presente na imagem publicada. Viola o espírito do
invariante I12 ("imagens multi-stage" — a separação existe no Dockerfile mas
falha silenciosamente em produzir o efeito pretendido).
**Frequência:** 100% (a imagem já construída tem o problema; não é
intermitente, é uma falha de build sistemática enquanto o `|| true` existir).
**Regra/ADR:** I12 (contentores sem privilégios/superfície desnecessária).
**Recomendação:** remover o `|| true` (ou substituir por um `pnpm prune` que
funcione de facto com `--filter`, por exemplo instalando com
`--prod --filter @home-erp/api...` desde o início em vez de instalar tudo e
depois tentar podar) e falhar a build se a poda não reduzir o tamanho.
Decisão de infraestrutura — fora do que esta fase pode alterar.
**Teste de regressão proposto:** no pipeline de build, `docker run --rm
<imagem> du -sh /app/node_modules` e falhar se exceder um limiar (por
exemplo 150 MB).
**Estado:** Confirmado e reproduzido.

---

**SEC-004 | Título:** `compose.prod.yaml` define `mem_limit`/`pids_limit`
só para o `backup-agent`; os serviços `api` e `web` não têm limites de
recursos
**Gravidade:** P3
**Área:** security (`deploy/compose.prod.yaml`)
**Commit:** 71db752
**Ambiente:** leitura do ficheiro (não corri a stack — fora do meu âmbito,
outro auditor corre os stacks Docker)
**Pré-condições:** n/a
**Passos exatos:** `grep -n "mem_limit\|pids_limit\|cpus:" deploy/
compose.prod.yaml` → só aparecem nas linhas do `backup-agent`.
**Esperado (I12):** "limites de recursos definidos" para os contentores.
**Observado:** `postgres`, `api` e `web` não têm `mem_limit`, `pids_limit` nem
`cpus`. Combinado com o SEC-001 (um pedido pode fazer o processo da API
morrer), a ausência de `pids_limit`/`mem_limit` no `api` significa que nada
impede, por configuração do Docker, que um processo descontrolado consuma
memória ou processos do anfitrião antes de rebentar.
**Evidência:** leitura direta de `deploy/compose.prod.yaml:108-111` (zona do
`backup-agent`) vs. ausência equivalente nos outros serviços.
**Impacto funcional:** nenhum hoje; é uma rede de segurança em falta, não um
sintoma.
**Impacto financeiro/segurança:** aumenta o risco de um problema de
disponibilidade (como o SEC-001) afetar também o anfitrião (memória/PIDs),
em vez de ficar contido ao contentor.
**Frequência:** permanente (configuração).
**Regra/ADR:** I12.
**Recomendação:** adicionar `mem_limit`/`pids_limit` (e `cpus`, se aplicável)
também a `api`, `web` e `postgres`, com valores adequados ao hardware
documentado (Mac/servidor doméstico).
**Teste de regressão proposto:** teste de configuração que falhe se algum
serviço do `compose.prod.yaml` não tiver `mem_limit`/`pids_limit`.
**Estado:** Confirmado e reproduzido (por leitura; não é um comportamento a
"reproduzir" em runtime, é uma ausência na configuração).

## 7. Triagem das dependências de produção (`audit-prod.json`)

| Pacote | Gravidade do advisory | Classificação | Razão |
| --- | --- | --- | --- |
| `proxy-addr` 2.0.7 | Crítica (GHSA-jqcg-44mw-7w3h, spoof de IP via IPv6 mapeado) | **Presente, NÃO alcançável** com a configuração atual | `TRUST_PROXY=loopback,uniquelocal` usa só os nomes pré-definidos do `proxy-addr`, que compilam para CIDR IPv4 simples (`10.0.0.0/8` etc.), nunca para a notação `::ffff:x.x.x.x/n` malformada que dispara o bug. Testei a biblioteca **instalada** com 400 027 endereços gerados por uma semente fixa (`20261126`) contra exatamente esta configuração: **zero falsos positivos de confiança**. Prova de controlo positivo: a MESMA biblioteca instalada, com a notação vulnerável escrita à mão (`::ffff:10.0.0.0/8`), confia em `8.8.8.8` — confirma que o bug existe na versão instalada, só não é alcançado pela configuração deste repositório. Ver `evidence/proxy-addr-check.txt`. Recomendo atualizar como precaução (uma futura alteração de `TRUST_PROXY` para uma notação `::ffff:` manual reintroduziria o risco), mas não é explorável hoje. |
| `body-parser` 2.3.0 | Alta (GHSA-27r3-jxmh-p828, DoS por bytes finais após `gzip`) | **Alcançável e explorado** | **SEC-001**. A classificação "alta" do advisory subestima o impacto real nesta aplicação (aqui derruba o processo inteiro, não só o pedido). |
| `multer` 2.2.0 (5 advisories) | Alta/Moderada/Baixa | **Não alcançável** | Zero ocorrências de `multer`, `FileInterceptor`, `FilesInterceptor`, `AnyFilesInterceptor` ou `multipart` em `apps/api/src`. A importação de ficheiros (`imports.service.ts`) recebe o conteúdo como campo de texto no corpo JSON, nunca como `multipart/form-data`. |
| `qs` 6.15.3 (3 advisories, moderadas) | Moderada | **Não alcançável** | O "query parser" do Express 5 usado aqui é `simple` (nativo, não `qs`) — confirmado (`express().get('query parser') === 'simple'`). O `body-parser` urlencoded (`extended:true`) usa `qs`, mas só com as opções por omissão; os três advisories exigem `comma:true`, `plainObjects:true` ou `allowPrototypes:true`, nenhuma delas configurada. A aplicação nunca chama `qs.stringify()` diretamente. |
| `js-yaml` 5.2.1 (2 advisories) | Alta/Moderada | **Não alcançável** | Só usado internamente por `@nestjs/swagger` para construir a especificação a partir dos decoradores TypeScript — nunca interpreta YAML vindo de um pedido. E está desligado em produção (`if (!config.isProduction)`). |
| `deepmerge-ts` 7.1.5 | Alta | **Não alcançável em runtime** | Só usado por `prisma>@prisma/config` (ferramentas do CLI do Prisma para ler `prisma.config.ts`), nunca pelo `@prisma/client` que executa as queries do processo em produção. Está presente na imagem (ver SEC-003) mas não é invocado por `dist/main.js`. |
| `effect` 3.21.0 | Alta | **Não alcançável em runtime** | Mesma razão que `deepmerge-ts` — ferramenta do CLI do Prisma. Contribui para o SEC-003 (tamanho/superfície da imagem), não é em si um caminho de ataque via HTTP. |

**`pnpm audit fix` e alterações ao lockfile não foram executados**, como
pedido.

## 8. O que não testei, e porquê

- **XSS através da interface React** (campos guardados renderizados pelo
  browser): confirmei por leitura estática que não há `dangerouslySetInnerHTML`
  nem `href` construído a partir de dados do utilizador em todo o
  `apps/web/src`, mas **não conduzi o browser headless** (`scripts/e2e/
  browser.mjs`) a criar um registo com `<script>`/`onerror=` no nome e
  verificar visualmente a renderização. Risco residual: um componente de
  terceiros ou uma prop `style`/`title` dinâmica que eu não tenha visto na
  leitura. Recomendo a outro auditor (ou a mim, numa sessão dedicada) correr
  esse passo com o Chrome headless.
- **Injeção de fórmula em CSV**: confirmei por leitura que `safeCell()`
  prefixa `=+-@`/tab/CR com uma `'`, mas não fiz o pedido real a
  `/reports/export/transactions` com uma descrição a começar por `=1+1` e
  inspecionei o ficheiro byte a byte. Risco residual baixo (o código é direto
  e teria sido fácil de testar; não o fiz só por gestão de tempo).
- **Convites e recuperação por email/telefone fora de banda**: não existe
  esse canal (entregue manualmente, por decisão de produto) — nada a testar.
- **MFA**: não implementado (ADR-0009 diz explicitamente "fica para depois") —
  não é uma lacuna desta auditoria.
- **Ataque distribuído por muitos endereços** ao limite de login: o próprio
  ADR-0020 documenta esta limitação como aceite ("não trava um ataque
  distribuído"). Não tentei simular múltiplos endereços reais (precisaria de
  IPs reais ou NAT, fora do que o ambiente permite); reconfirmei a limitação
  por leitura, não por medição.
- **Crescimento de memória do limitador sob horas de ataque real**: o `maxKeys`
  fixo (5000 por sub-limitador) limita matematicamente o consumo, confirmado
  por leitura do código; não corri um ataque de longa duração a medir RSS do
  processo (sem endpoint de instrumentação, exigiria profiling externo que não
  tive tempo de montar).
- **O outro proxy em produção** (o aviso do ADR-0020 sobre um proxy adicional
  à frente do nginx do ERP) não foi testado — exigiria montar essa topologia
  específica; o ADR já documenta a limitação.
- **Testes de carga** (>50 pedidos concorrentes) não foram feitos, respeitando
  o limite do mandato.

### Fragilidades que vejo na suite de testes existente para esta área

- Os testes de `login-throttle.bursts.spec.ts` e `nginx-config.test.mjs`
  (mencionados na documentação) cobrem exatamente os vetores que confirmei
  — é bom sinal que a minha verificação independente concorde com eles, mas
  não encontrei testes automatizados equivalentes para os **outros** pontos
  que verificam password (confirmação de restauro, convites, mudança de
  password) além do que a documentação diz ter sido medido manualmente a
  26/11/2026. Caso de regressão sugerido: um teste único que itere sobre os
  quatro endpoints com uma função partilhada, para não deixar um futuro quinto
  endpoint sem a mesma garantia.
- Não encontrei, na árvore de testes, nada equivalente ao oráculo de 65
  relações desta auditoria (verificação de isolamento ao nível da base de
  dados, independente da aplicação) — os testes existentes (mencionados como
  `e4143eb test: sweep every route for cross-household access` no histórico)
  parecem testar pela API, não pela base de dados; os dois são complementares.
- Não há, no código, nenhuma validação central contra bytes de controlo em
  texto livre (SEC-002) — cada DTO usa `@IsString()`/`@Length()`, que não
  despista isto; um `@Matches(/^[^\x00-\x08\x0B\x0C\x0E-\x1F]*$/)` partilhado
  evitaria a classe inteira de problemas.

## 9. Resumo de contagens

- **P0:** 1 (SEC-001)
- **P1:** 0
- **P2:** 2 (SEC-002, SEC-003)
- **P3:** 1 (SEC-004)
- **Confirmados e reproduzidos:** 4 de 4
- **Rotas exercitadas com payload válido:** 149/155 operações distintas (96%);
  as 6 restantes foram todas exercitadas (reached) e explicadas uma a uma
  (nenhuma ficou sem explicação).
