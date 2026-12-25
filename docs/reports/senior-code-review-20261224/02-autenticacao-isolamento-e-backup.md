# Revisão sénior — dia 2: autenticação, autorização, isolamento, segredos, logs e backup

Data da revisão: 24/12/2026 (execução do dia 2, antecipada pelo proprietário).
Commit revisto: `origin/main` em `8c52a256` (`feat(video-downloads): add domain rules for source URLs, file names, jobs and formats (#597)`).
Âmbito: autenticação e sessões, autorização e papéis, isolamento entre households na área de plataforma, gestão de segredos, logs e erros, backup e restauro (`apps/api/src/platform/backup`, `apps/backup-agent`), e os testes e ADR desta área.
Método: leitura de código por subagentes em lotes (dois em paralelo, em rondas), verificação pela sessão principal dos achados críticos e altos, e leitura dos ADR relevantes. **Nenhum código, teste ou configuração foi alterado. A suite de testes não foi executada.** Não houve acesso a base de dados, Docker, rede, produção ou backups reais.

## Resumo

Nenhum achado crítico. **Três achados altos no backup-agent e um alto plausível na guarda da base de testes**, todos verificados por leitura:

- **L6-01** — o backup manual (`POST /v1/backups`) não passa pela guarda de manutenção que só existe para o backup agendado. Depois de um restauro em estado `needs_attention`, um backup manual com `--prune` pode empurrar os backups bons para fora da retenção.
- **L6-02** — `maintenance()` trata qualquer erro de leitura ou JSON inválido como «sem manutenção». A falha é aberta: o bloqueio desaparece exatamente quando o ficheiro está corrompido.
- **L6-03** — `restore-concurrency.spec.ts` tem dez testes que são `expect(true).toBe(true)` e declaram cobertura de BKP-015 e BKP-021 que não existe. A zona de restauro concorrente não tem nenhuma proteção de teste.
- **L4-06** (alto, plausível) — a guarda da base de testes valida o `hostname` mas ignora a query string da URL; não foi confirmado se o driver `pg` aceita `host=` na query e substitui o anfitrião validado.

Médios relevantes para isolamento e autorização:

- **L2-02** — a auditoria de revogação de credencial de API escolhe a primeira pertença sem filtrar `revokedAt`; o evento pode ficar no household errado.
- **L3-07** — o comando `restore-access` reativa todas as pertenças e contas desativadas do utilizador, incluindo as revogadas deliberadamente num outro agregado.
- **L2-01** — a troca de palavra-passe não toma `lockResetsOf` antes de escrever, contra o ADR-0032 (risco de `40P01`, plausível).
- **L2-03** — falha na escrita de auditoria de backup/restauro é engolida; o restauro segue sem registo persistido.

Não há segredos reais nos ficheiros lidos. Os valores de teste são sintéticos.

## Lotes e cobertura da leitura

| Lote | Conteúdo | Ficheiros | Lidos por inteiro | Achados (crítico / alto / médio / baixo) | Ficheiro de achados (fora do repositório) |
| --- | --- | --- | --- | --- | --- |
| 1 | `app.module`, `main.ts`, `finance/imports` (guardas), `finance/inbox`, `finance/transactions` (filtro), refunds, mail, attachments, auth (núcleo, convites, registo, limitadores) | 39 | 39 | 0 / 0 / 4 / 7 | `ACHADOS-lote1.md` |
| 2 | Auth (password, sessões, convites, recuperação, limitadores, guard), backup (controlador, serviço, testes), CLI de credenciais | 25 | 25 | 0 / 0 / 3 / 13 | `ACHADOS-lote2.md` |
| 3 | `apps/api/src/platform`: CLI, HTTP, instância, OAuth, pessoas, armazenamento, visibilidade | 36 | 36 | 0 / 0 / 6 / 12 | `ACHADOS-lote3.md` |
| 4 | Testes de integração de isolamento, HTTP, anexos, investimentos, guarda da base de testes | 21 | 21 | 0 / 1 (plausível) / 5 / 9 | `ACHADOS-lote4.md` |
| 5 | Testes de integração de OAuth, MCP remoto, `price-tracking`, sessão, pessoas, `apps/backup-agent` (testes e configuração) | 18 | 18 | 0 / 0 / 7 / 10 | `ACHADOS-lote5.md` |
| 6 | `apps/backup-agent/src` (código e testes) | 27 | 27 | 0 / 3 / 4 / 8 | `ACHADOS-lote6.md` |
| D | 14 ADR relevantes, `docs/constitution/03-security-invariants.md`, `docs/engineering/01-engineering-standard.md`, skills `home-erp-review` e `home-erp-security-audit`, `AGENTS.md`, `docs/operations/01-current-state.md` | 19 + 1 (ver secção 6) | 19 + 1 | 0 / 0 / 5 / 8 (D-01 descartado, ver secção 4) | `ACHADOS-docs.md` |

Os ficheiros de achados dos subagentes ficam fora do repositório (pasta de trabalho da sessão) e não são versionados; o que importa para o proprietário está neste documento.

**Limite de âmbito.** A área foi lida por inteiro (166 ficheiros de código, testes e configuração, lotes 1 a 6). O requisito «filtro de `household_id` em todas as leituras e escritas de toda a API» **não foi cumprido por leitura integral**: os módulos financeiros e de domínio (exceto guardas de importação, reembolsos, caixa de entrada e transações) não foram lidos neste dia. O que se afirma sobre isolamento refere-se à área de plataforma e aos ficheiros indicados.

## 1. Achados altos

### L6-01 — Backup manual sem guarda de manutenção
- **Ficheiro:linha:** `apps/backup-agent/src/jobs.ts:186` (`startBackup`) e `apps/backup-agent/src/server.ts:95` (`POST /v1/backups`).
- **Descrição:** a guarda `if (trigger === 'schedule' && this.maintenance())` só se aplica ao backup agendado. O pedido manual chama `startBackup('manual')` sem verificação. O comentário diz que, com escritas bloqueadas, o estado pode estar meio restaurado.
- **Porque é um problema:** viola a intenção declarada no comentário e a proteção de retenção depois de um restauro.
- **Cenário de falha (impacto plausível):** o restauro termina em `needs_attention`; o operador, ou um script, chama `POST /v1/backups` com `--prune`; o backup de um estado parcial passa a verificação e a retenção remove os backups bons.
- **Severidade:** alto.
- **Recomendação:** aplicar a mesma guarda a qualquer trigger, ou recusar o backup manual quando a manutenção está ativa, com teste que o afirme.
- **Marca:** confirmado por leitura (código); impacto plausível.

### L6-02 — `maintenance()` falha aberto
- **Ficheiro:linha:** `apps/backup-agent/src/jobs.ts:83-89`.
- **Descrição:** `maintenance()` faz `try { JSON.parse(readFileSync(...)) } catch { return null; }`. Qualquer erro (permissões, ficheiro truncado, JSON inválido) é tratado como «sem manutenção».
- **Cenário de falha:** o ficheiro de manutenção fica truncado a meio de uma escrita (sem fsync, ver L6-04); o agendador volta a correr backups e retenção sobre um estado parcial.
- **Severidade:** alto.
- **Recomendação:** tratar só `ENOENT` como «sem manutenção»; para outros erros, tratar como manutenção ativa e registar o motivo.
- **Marca:** confirmado por leitura (ordem e tratamento do erro); ocorrência plausível.

### L6-03 — Testes de restauro concorrente são placeholders
- **Ficheiro:linha:** `apps/backup-agent/src/restore-concurrency.spec.ts:27-132` (dez testes; o exemplo confirmado está em 20-40).
- **Descrição:** os testes têm comentários com a intenção e terminam em `expect(true).toBe(true); // Placeholder`. Os títulos afirmam verificação de diretórios temporários e de nomes de restauro, que nenhum código de teste exerce.
- **Porque é um problema:** a suite passa com verde para uma funcionalidade sem cobertura. Os identificadores BKP-015 e BKP-021 são citados como cobertos.
- **Severidade:** alto (zona crítica de restauro sem proteção).
- **Recomendação:** apagar os placeholders ou implementar os casos (colisão de nomes, diretórios existentes, restauros rápidos sucessivos) contra `restore-live.sh` com ficheiros de teste, e corrigir a referência aos identificadores.
- **Marca:** confirmado por leitura.

### L4-06 — Guarda da base de testes ignora a query string (plausível)
- **Ficheiro:linha:** `apps/api/test/integration/database-guard.ts:30-37`.
- **Descrição:** a guarda valida `url.hostname` (loopback) e o nome da base (`_it`), mas não valida os parâmetros da query. Se o driver aceitar `host=` na query e usar esse valor em vez do anfitrião validado, a ligação pode ir para um servidor remoto; a suíte faz `TRUNCATE` e apagações.
- **Cenário de falha (plausível):** `TEST_DATABASE_URL=postgresql://127.0.0.1/homeerp_it?host=servidor-remoto` passa a validação e o driver liga-se a `servidor-remoto`.
- **Severidade:** alto (plausível; o comportamento do driver não foi verificado).
- **Recomendação:** rejeitar URLs com query string, ou validar também `host` e `hostaddr`; acrescentar teste negativo na própria guarda (`database-guard.spec.ts` já existe).
- **Marca:** plausível (código confirmado; comportamento do driver não verificado).

## 2. Achados médios

### Autenticação e sessões

- **L2-01 — Troca de palavra-passe fora da ordem de bloqueios do ADR-0032.** `apps/api/src/platform/auth/password.service.ts:34-47` (`change`) e `:116-124`. Não toma `lockResetsOf(tx, userId)` antes de atualizar `user`, sessões e ligações. Risco de `40P01` com uso simultâneo de uma ligação de recuperação (plausível; não reproduzido). Recomendação: tomar o bloqueio como primeira instrução da transação e acrescentar teste (ver L2-12).
- **L1-01 — Registo recusado conta como falha de login.** `apps/api/src/platform/auth/auth.service.ts:112-115`. Registos recusados antes do hash contam no mesmo limite de 30 por IP do login; um IP com 30 registos recusados fica com o login bloqueado 10 minutos. Confirmado por leitura.
- **L2-03 — Falha de auditoria de backup/restauro engolida.** `apps/api/src/platform/backup/backup.service.ts:74-83`, chamadas em `backup.controller.ts:72`, `:88` e `:115`. `audit` apanha o erro, regista só um aviso e o restauro prossegue. Recomendação: tratar a falha na auditoria de `backup.restore_requested` e `backup.started` como erro (fail-closed), ou registar a decisão num ADR. Confirmado por leitura (comportamento); a política é decisão do dono.

### Isolamento e autorização

- **L2-02 — Auditoria de revogação de credencial gravada no household errado.** `apps/api/src/platform/cli/api-token.ts:72-75` e `:85-101`. `revokeApiTokens` usa `memberships[0]` sem filtrar `revokedAt`, em vez de `session.apiHouseholdId`. Cenário confirmado por leitura: utilizador com pertença A já revogada e B ativa; a revogação grava `api_token.revoked` com `householdId = A`. O teste só usa utilizadores com uma pertença (L2-14). Confirmado.
- **L3-07 — Restauro de acesso reativa tudo.** `apps/api/src/platform/cli/restore-access.ts:38-42` (`updateMany` sobre todas as pertenças e contas). Reativa pertenças revogadas deliberadamente por um administrador de outro agregado e contas desativadas à mão. Exige acesso ao servidor, por isso o impacto é operacional. Confirmado por leitura; impacto depende da intenção de D12, não lida.
- **L3-01 — Renomear o próprio perfil não verifica nome duplicado.** `apps/api/src/platform/people/profile.service.ts:126-133` e `:84-90`, comparado com `people.service.ts:97-111` (`assertNameFree`). Cenário: pessoa «Ana» sem login; membro renomeia o perfil para «ana» → duas pessoas ativas com o mesmo nome. Confirmado.
- **L3-02 — Pessoa com acesso revogado não pode ser arquivada nem renomeada.** `apps/api/src/platform/people/people.service.ts:57-70` (`:63` e `:68`). A condição não filtra `revokedAt`; `list()` trata o caso como estado distinto, `update()` não. Confirmado por leitura; intenção plausível.
- **L3-03 — Limite global de 500 clientes OAuth sem remoção.** `apps/api/src/platform/oauth/oauth.service.ts:27` e `:136-139`. Não há caminho de remoção de `oAuthClient`; cada reconexão de conector consome uma entrada. Após 500, `POST /oauth/register` falha para todos até alguém apagar linhas na base. Confirmado; afeta a disponibilidade dos conectores MCP (ADR-0051).
- **L3-08 — Escrita de armazenamento sem fsync antes da referência.** `apps/api/src/platform/storage/filesystem-storage.ts:23-41`. Escreve no caminho final com `wx` e fecha sem `fsync`; a linha de `FileObject` é gravada depois. Após falha de energia pode haver referência para blob vazio ou parcial. Plausível.
- **L5-01 — Opção `--backup-unfinished` sem validação numérica.** `apps/backup-agent/src/compat-cli.ts:40` (com `compat.ts:110`, `restore-isolated.sh:74`, `restore-live.sh:225`). `Number()` devolve 0 ou NaN para valores vazios ou não numéricos, e a verificação de migrações falhadas deixa de bloquear. Confirmado por leitura; impacto plausível.
- **L2-07 (baixo, ver secção 3)** — ligações de recuperação emitidas pela CLI sobrevivem à retirada de acesso.

### Backup e restauro

- **L6-04 — Escrita de estado sem fsync antes do rename.** `apps/backup-agent/src/state.ts:74-78` e `jobs.ts:96-98`. Plausível.
- **L6-05 — `state.json` ilegível reinicia o agendamento desligado, sem aviso.** `apps/backup-agent/src/state.ts:62-69`. Confirmado por leitura.
- **L6-06 — SIGTERM não aguarda nem termina o script.** `apps/backup-agent/src/main.ts:30` e `runner.ts:52-56`. A recuperação no arranque pode correr em paralelo com um script ainda ativo. Plausível.
- **L6-10 — Testes do servidor do agente cobrem só dois casos.** `apps/backup-agent/src/server.spec.ts`. Sem cobertura de 401, 413, nome de backup inválido, confirmação de restauro e de limpeza. Confirmado por leitura.
- **L5-13 (baixo)** — timeout de drenagem com recuo silencioso, `apps/backup-agent/src/config.ts:63-66`.

### Testes de isolamento e de segurança

- **L4-01 — Teste de isolamento aceita dois estados.** `apps/api/test/integration/http/write-isolation-http.itest.ts:127-129` afirma `[400, 404]`; devia afirmar 404 exato, senão uma resposta 400 de validação passa como isolamento.
- **L4-02 — Ordem da auditoria do backup não verificada.** `apps/api/test/integration/http/backup-http.itest.ts:142-155`. O título afirma que a auditoria é gravada antes do agente; a ordem não é testada.
- **L4-03 — Lista de membros sem asserção negativa.** `investments-access-reports-http.itest.ts:106-111`.
- **L4-04 — Relatórios e exportações só com estado 200.** `investments-access-reports-http.itest.ts:183-210`. Sem conteúdo verificado nem teste de outra casa.
- **L4-05 — Uploads recusados sem verificar efeitos.** `attachments-http.itest.ts:104-126`. Não se confirma que não há registo de `fileObject` nem ficheiro em disco (plausível).
- **L5-02 — Sem teste de isolamento entre households no OAuth HTTP.** `apps/api/test/integration/oauth-http.itest.ts:146-151`.
- **L5-03 — Asserções só negativas para hashes de código e de token.** `oauth-remote-mcp.itest.ts:266-268`. Passam mesmo sem persistência.
- **L5-04 — Expiração de access token, refresh e código não testadas.** `oauth-remote-mcp.itest.ts:113`; previstas no ADR-0051 (1 h, 90 dias, 60 s).
- **L5-05 — Revogação de pertença só testada na troca do código.** `oauth-remote-mcp.itest.ts:199-207` (plausível).
- **L5-06 — Revogação de sessão do utilizador não testada.** `oauth-remote-mcp.itest.ts:272-289` (ADR-0051 §7); só o caminho da CLI está coberto.
- **L5-07 — Teste de isolamento de `price-tracking` sem asserções.** `apps/api/test/integration/price-tracking/isolation.itest.ts:73-91`. O título promete isolamento de observações e alertas; nenhuma asserção os verifica.
- **L2-12** — testes de troca de palavra-passe não verificam o bloqueio nem as ligações (`password.service.spec.ts:83-97`). Ver L2-01.

## 3. Achados baixos

| ID | Ficheiro:linha | Resumo | Severidade |
| --- | --- | --- | --- |
| L1-05 | `finance/exchange-rates/rate-policy.ts:75-95` | Só a última taxa vai para `usage` | baixo |
| L1-06 | `finance/imports/imports-file-readers.spec.ts:52` | Teste IMP-017 com asserções condicionais; passa vazio | baixo |
| L1-07 | `finance/imports/import-ledger-guards.ts:187` | Comentário órfão | baixo |
| L1-08 | `platform/auth/credential-throttle.ts:62-65` | Mensagem sem `messageCode` | baixo |
| L1-09 | `platform/attachments/attachments.controller.ts:57,70` e `service:61` | `label` pode chegar como array e dar 500 (plausível) | baixo |
| L1-10 | `finance/refunds/refund-guards.spec.ts:33-39` | `findMany` sem asserção de household | baixo |
| L1-11 | `platform/auth/auth-members.spec.ts:8-19` | Mock ignora `where`; sem caso negativo | baixo |
| L2-04 | `backup/backup.controller.ts:115` | Auditoria do restauro com `entityId` do household, sem nome do backup | baixo |
| L2-05 | `auth/auth.service.ts:97-98` | Palavra-passe curta no registo: 409 e código `_LITERAL`; o resto da API usa 400 | baixo |
| L2-06 | `cli/api-token.ts:82-84` | Revogação OAuth antes de validar household, sem transação | baixo |
| L2-07 | `auth/members.service.ts:77-80` | Ligações da CLI (household nulo) não são revogadas na retirada de acesso (plausível) | baixo |
| L2-08 | `auth/password.service.ts:71` | Recuperação recusada por pertença revogada noutro household (plausível; regra de negócio) | baixo |
| L2-09 | `backup/backup.service.ts:61` | Corpo de resposta lido sem limite de tamanho | baixo |
| L2-10 | `auth/login-throttle.ts:52-78` | Expulsão O(n) no limitador (plausível) | baixo |
| L2-11 | `auth/login-throttle.bursts.spec.ts:41-52` | Teste de rajadas conta qualquer não-429 como avaliado | baixo |
| L2-13 | `auth/invites.service.spec.ts:286-292` | Nome do teste promete isolamento não testado | baixo |
| L2-14 | `cli/api-token.spec.ts` | Sem testes de `runApiTokenCommand` nem de várias pertenças | baixo |
| L2-15 | `backup/backup.spec.ts:21,133,182-196` | Diretório temporário não removido; parâmetro sem uso; espera por microtarefas | baixo |
| L2-16 | `backup/backup.spec.ts:80-130` | Sem testes de `destination`, `id` do job nem conteúdo da auditoria | baixo |
| L3-04 | `oauth/oauth.service.ts:25-26` | Comentário diz que o registo OAuth não tem rate limit; já tem | baixo |
| L3-06 | `http/problem-details.filter.ts:78` | Query string devolvida no campo `instance` (o log já a retira) | baixo |
| L3-09 | `storage/orphan-collection-scheduler.ts:37-40` | Parada não aguarda recolha em curso (plausível) | baixo |
| L3-10 | `people/people.service.ts:44-54,97-111` | Verificação de nome sem índice único nem transação (plausível) | baixo |
| L3-11 | `people/people.service.ts:104` e `shared/like.ts:5` | `likeLiteral` usado com `equals`; SQL não confirmado (plausível) | baixo |
| L3-12 | `people/profile.service.ts:126-133` | Rename altera `User.displayName` global, `Person` só no agregado (plausível) | baixo |
| L3-13 | `people/profile.service.ts:146-151` | Auditoria marca `displayName` mesmo sem alteração | baixo |
| L3-14 | `people/start-pages.spec.ts:29-31` | Teste tautológico | baixo |
| L3-15 | `visibility/holder-visibility.spec.ts:27-100` | Só o ramo permissivo é testado | baixo |
| L3-16 | `people/*` | Sem testes unitários de `PeopleService` e `ProfileService` | baixo |
| L3-17 | `storage/orphan-collector.spec.ts:77` | Asserção fraca sobre conteúdo da auditoria | baixo |
| L3-18 | `people/avatar.spec.ts:25-27` | Teste compara constante consigo própria; fronteira de tamanho sem teste (plausível) | baixo |
| L4-07 a L4-15 | testes de integração (`apps/api/test/integration/*`) | Detalhes de asserções e limpezas globais (ver `ACHADOS-lote4.md`) | baixo |
| L5-08 | `apps/backup-agent` (replay) | Auditoria do replay não verificada | baixo |
| L5-09 | allowlist OAuth | `localhost:6274` fora do ADR-0051 §5 (plausível) | baixo |
| L5-10 | testes OAuth | Limpezas globais nas tabelas OAuth | baixo |
| L5-11 | `people.itest.ts:138-147` | Membro de teste aleatório | baixo |
| L5-12 | `session-logout.itest.ts` | Trigger residual | baixo |
| L5-14 | `apps/backup-agent` | `INFO.txt` ilegível torna o conjunto íntegro (plausível) | baixo |
| L5-15 | `jobs.spec.ts` | Asserções `every()` com lista vazia | baixo |
| L5-16 | `apps/backup-agent` | `destinationId` inválido: 400 num endpoint, 202 noutro | baixo |
| L5-17 | testes de backup | Diretórios temporários não removidos; nome enganador | baixo |
| L6-07 a L6-09 | `apps/backup-agent` | Limite negativo em `server.ts:108`; registos órfãos; sanitizador sem segredos curtos; `hour` nulo aceite; tar sem verificação | baixo |

Os detalhes completos de cada ID estão nos ficheiros de achados dos subagentes (ver tabela de cobertura). Os IDs L4-07 a L4-15, L5-08 a L5-17 e L6-07 a L6-09 foram resumidos a partir do relatório do subagente e **não foram verificados linha a linha pela sessão principal**; são tratados como baixos, sem prioridade de correção.

## 4. Decisões registadas (ADR e invariantes) contra o código

Leitura dos ADR relevantes, da constituição (`03-security-invariants.md`), do padrão de engenharia, das skills de revisão e segurança e de `AGENTS.md`, com verificação no código das partes da área. Achados com ID `D-`.

### Descartado: D-01 (limites partilhados por falta de `TRUST_PROXY`)

O relatório de documentação apontava D-01 como alto, por afirmar que `deploy/compose.prod.yaml` não define `TRUST_PROXY`. **Esta afirmação está errada.** Verificado na sessão principal: `deploy/compose.prod.yaml:58` define `TRUST_PROXY: loopback,uniquelocal` (com o comentário de que o nginx está noutro contentor da rede privada), e `deploy/nginx.conf:58` substitui `X-Forwarded-For` por `$remote_addr`. Em produção `req.ip` é o cliente, e os limites por endereço funcionam. Fica um resíduo, baixo: o valor por omissão `loopback` (`apps/api/src/platform/config/env.ts:115`) não serve se o nginx correr fora deste compose. Não é achado de produção.

### Achados D (médios e baixos)

| ID | Severidade | Regra | Ficheiro:linha | Resumo |
| --- | --- | --- | --- | --- |
| D-02 | médio | I3; ADR-0009 (mensagens que não revelam se a conta existe) | `auth/auth.service.ts:146-148`, `:250-252` | O registo responde 409 `AUTH_EMAIL_TAKEN` a um email já registado, o que permite enumerar contas enquanto o registo estiver aberto (ver D-07 no ADR) |
| D-03 | médio | ADR-0035 (um único OWNER por agregado; mitigação de migração ausente) | `prisma/migrations/20261218100000_household_roles_without_admin/migration.sql:3`; `auth/members.service.ts:50-84` | A migração só troca `ADMIN` por `MEMBER`, sem verificar OWNER; `setRole` e `revoke` deixam rebaixar ou retirar o último OWNER; o backup exige OWNER |
| D-04 | médio | ADR-0035 (papéis independentes) | `auth/password.service.ts:55-81`; `backup/backup.service.ts:38-42` | O administrador da instância pode emitir recuperação para o OWNER, redefinir-lhe a palavra-passe e cumprir sozinho as duas condições de backup e restauro |
| D-05 | médio | ADR-0034 (oito rotas, todas GET; acrescentar é decisão de revisão) | `finance/calendar/calendar.controller.ts:85`; `finance/recurring/recurring.controller.ts:83`; `finance/investments/investments.controller.ts:67,103`; e as oito áreas do ADR | 12 rotas com `@ApiReadOnlyAllowed()`, quatro acima do que o ADR autorizou (calendário, recorrências e investimentos); o teste em `session.guard.spec.ts:302` fixa a lista alargada sem atualizar o ADR. Isolamento mantém-se |
| D-06 | médio (plausível) | ADR-0051 §5 (registo com limite de taxa) | `oauth/oauth.service.ts:27,136-139` | Teto global de 500 clientes sem exclusão; um atacante pode negar o registo a todos (ver L3-03) |
| D-07 | baixo | ADR-0034 (Bearer só para credenciais de API) | `auth/session.guard.ts:115-124`, `:71` | `Bearer` aceita também sessões de browser, sem decisão registada. Sem escalada de papel |
| D-08 | baixo (plausível) | ADR-0020 (sessão nunca muda de casa em silêncio); ADR-0032 | `auth/auth.service.ts:312-337`, `:385`; `auth/members.service.ts:62-84` | Corrida entre `login` e retirada de acesso num utilizador com duas casas pode criar sessão que resolve para outra casa |
| D-09 | baixo | documentação fiel ao código (AGENTS.md) | `docs/decisions/ADR-0032-…md:52`; `cli/reset-password.ts:32` | O ADR diz que as ligações da CLI não têm household e não são revogadas na retirada; o código atribui `memberships[0]` e a retirada revoga-as nesse agregado |
| D-10 | baixo | ADR-0009 (revogação por dispositivo) | `auth/auth.controller.ts:91-96`; `auth/access.controller.ts:40-83` | Não há rota para listar nem revogar sessões de outros dispositivos; só a troca de palavra-passe, a recuperação ou a retirada de acesso as terminam |
| D-11 | baixo | ADR-0051 §5 (redirects conhecidos) | `oauth/oauth-rules.ts:37`, `:43-61`; `oauth/oauth.service.ts:124` | Redirect de loopback e regex do ChatGPT são mais amplos do que o ADR; o nome do cliente não é verificado no consentimento |
| D-12 | baixo (plausível) | ADR-0051 §5 (consentimento mostra o agregado) | `oauth/oauth.service.ts:200-203` | `describe` não devolve o nome do agregado; o ecrã não foi lido |
| D-13 | baixo (plausível) | ADR-0051 passo 4 (validação com MCP Inspector) | `http/same-origin.middleware.ts:19-26`; `main.ts:42` | POST a endpoints OAuth públicos de uma origem fora de `CORS_ORIGINS` recebe 403; sem risco de segurança |
| D-14 | baixo | documentação fiel ao código | `ADR-0009` linha 56 (SameSite); `ADR-0020` linha 51 (caminho da CLI); `ADR-0034` linha 53 (caminho do `api-token`); ADR-0025 e ADR-0032 marcados «Proposto» | Textos desatualizados face ao código; o estado «Proposto» de ADR-0025 e ADR-0032 é decisão do proprietário |

### Contestações de ADR (escolhas, não defeitos)

1. **ADR-0020, premissa do proxy.** O texto assume «outro proxy à frente do nginx». A topologia de produção já tem `TRUST_PROXY` definido; a premissa está desatualizada e deve ser atualizada. A mitigação «não expor o ERP à internet» não cobre o bloqueio global dentro da LAN.
2. **ADR-0020, registo aberto por omissão.** `apps/api/prisma/core.prisma:405` e `prisma/migrations/20261122090000_instance_settings/migration.sql:7` deixam `registrationOpen` a `true`. Proposta: fechar por omissão após o primeiro administrador. Severidade média.
3. **ADR-0020, exceções de leitura.** O código permite `setAvatar` e `clearAvatar` (`platform/people/people.controller.ts:87-95`) a sessões só de leitura; o ADR não os lista. Ou se acrescenta ao ADR, ou se retira a exceção.
4. **ADR-0035, OWNER e administrador.** D-04 mostra que a separação de papéis não separa pessoas. Proposta: recuperação para o OWNER só com a sua confirmação.
5. **ADR-0009, mensagens neutras.** Ou se corrige o registo (D-02), ou se aceita a exceção no ADR com a justificação do registo aberto.
6. **ADR-0034, escopo de leitura.** Decidir sobre investimentos, calendário e recorrências antes de o ADR-0051 abrir a exposição externa (D-05).
7. **ADR-0051, §5.** Registar o redirect de loopback e a regex do ChatGPT como exceções, ou retirá-las (D-11).
8. **ADR-0032, limitações.** Corrigir a descrição da CON-019-LC (D-09).

### Matriz resumida

| Item | Estado |
| --- | --- |
| ADR-0009 (sessões internas) | Conforme nas partes lidas; D-02, D-07, D-10, D-14 |
| ADR-0010 (armazenamento) | Conforme: nome físico UUID do servidor, escrita `wx`, MIME pelo conteúdo, `nosniff`; SHA-256 não verificado ao nível de tabela |
| ADR-0016 (release) | Conforme no ponto lido (`SYSTEM_INFO_TOKEN` com comparação em tempo constante) |
| ADR-0018 (pessoas e convites) | Conforme (convites só do administrador, validade 1 a 30 dias, uso único) |
| ADR-0020 (controlo de acesso) | Conforme nas partes lidas; D-02, D-04, D-08, D-09; premissa do proxy contestada |
| ADR-0025 (limites persistentes) | Implementado apesar de «Proposto»; D-14 |
| ADR-0026 (base perdida) | Conforme; desvio I13 declarado no próprio ADR |
| ADR-0032 (ordem de bloqueios) | Emissão e retirada conformes; troca de palavra-passe sem advisory (L2-01); D-08, D-09 |
| ADR-0034 (MCP só de leitura) | Conforme no essencial; D-05 e D-07 |
| ADR-0035 (papéis) | ADMIN removido; OWNER único não garantido (D-03); D-04 |
| ADR-0038 (escrita MCP) | Conforme (escrita só pela submissão à pilha de documentos) |
| ADR-0050 (visibilidade global) | Conforme (`seesEveryHolder()` devolve sempre `true`) |
| ADR-0051 (OAuth MCP) | PKCE S256, código de 60 s de uso único, rotação com reutilização, revogação RFC 7009; D-06, D-11, D-12, D-13 |
| I1 (isolamento) | Conforme nas rotas lidas; não verificado em todas as consultas de finanças |
| I2 (autorização no backend) | Conforme: guarda global fail-closed, `@Public()` explícito |
| I3 (credenciais) | Conforme; D-02 e D-10 |
| I4 (segredos) | Não verificado (`secret-scan` não executado) |
| I6 (logs e auditoria) | Conforme nas partes lidas: sem query string nem texto de Prisma nos logs |
| I7 (sem stack traces ao cliente) | Conforme (`INTERNAL_ERROR` genérico em produção) |
| I8 (imutabilidade financeira) | Não verificado em profundidade |
| I9 (IA não escreve) | Não verificado em profundidade |
| I11 (superfície de rede) | Conforme: só o `web` publica porta |
| I12 (contentores) | Conforme: utilizadores não-root, `read_only`, `cap_drop: [ALL]` |
| I13 (migrations no arranque) | Desvio declarado no ADR-0026 |
| I15 (fail-closed) | Conforme: `validateSession` devolve `null` em qualquer falha |

Notas da leitura de `apps/backup-agent/src/server.ts`: token comparado em tempo constante, corpo limitado a 4096 bytes, restauro exige a confirmação `RESTAURAR <nome>`, nomes validados. Sem desvio encontrado.

### Cobertura da leitura de documentação

Lidos por inteiro: os 14 ADR listados (0009, 0010, 0016, 0018, 0020, 0025, 0026, 0032, 0034, 0035, 0038, 0046, 0050, 0051), `03-security-invariants.md`, `01-engineering-standard.md`, `skills/home-erp-review` (dois ficheiros), `skills/home-erp-security-audit/SKILL.md`, `AGENTS.md` (versão do repositório) e `docs/operations/01-current-state.md`.

Não lidos: `skills/home-erp-development/references/classes/seguranca-permissoes.md` e `aprendizagem.md` (referidos pelo SKILL de segurança, fora da lista); `ecrãs web` (`apps/web`); `apps/mcp-server`; `platform/attachments/*`; `platform/storage/orphan-collector.ts`; testes de integração (lidos no lote 4 e 5); `docs/operations/26-conectores-mcp-remotos.md`.

## 5. Testes da área

Resumo transversal:

- **Testes negativos de isolamento ausentes ou fracos:** L1-03 (anexos sem teste de isolamento em attach, list e download), L2-13, L4-01, L4-03, L4-04, L5-02, L5-07.
- **Testes que não conseguem falhar:** L6-03 (placeholders), L5-03 (asserções só negativas), L3-14 (tautologia), L3-17, L2-11 (contagem permissiva), L1-06 (asserções condicionais).
- **Lacunas de cobertura em zonas críticas:** ordem de bloqueios em troca de palavra-passe (L2-12), restauro concorrente (L6-03), CLI de credenciais (L2-14), expiração OAuth (L5-04), revogação de sessão (L5-06).
- **Mocks em excesso:** L1-11 (mock que ignora `where`), L2-12 (`lockResetsOf` e `issueResetToken` mockados globalmente).

## 6. Cobertura: o que foi lido, o que não foi

### Ficheiros da área lidos por inteiro

Os 166 ficheiros da lista de trabalho (`apps/api/src/platform/**` relevante, `apps/api/src/modules/finance/{imports,inbox,refunds,transactions,exchange-rates}` com guardas, `apps/api/src/modules/mail/domain`, `apps/api/src/modules/video-downloads/domain/file-name*`, `apps/api/src/app.module.ts`, `apps/api/src/main.ts`, testes de integração de isolamento, OAuth, backup, pessoas, anexos e investimentos listados nos lotes, e todo o `apps/backup-agent`) foram lidos por inteiro pelos subagentes dos lotes 1 a 6, com registo ficheiro a ficheiro nos respetivos relatórios. Os lotes 1, 2, 3, 4, 5 e 6 declaram 39, 25, 36, 21, 18 e 27 ficheiros lidos por inteiro, respetivamente.

### Não lido ou lido só em parte

- **Isolamento no resto da API:** módulos de domínio financeiro fora dos guardas acima (contratos, faturas, cartões, calendário, investimentos, categorização, benefícios, fornecedores, `price-tracking`, `game-deals`), e os controladores/serviços que chamam as guardas. Não foi feita leitura de `household_id` nesses módulos neste dia.
- **Chamadores de funções-chave** (`countLine` em `import-ledger-guards.ts`, `transactions.service/controller`, `invites.service`, `password.service` na parte de consumo de ligação): citados mas não lidos.
- **Scripts de backup e restauro:** `apps/backup-agent` foi lido, mas `backup.sh`, `restore-live.sh`, `restore-isolated.sh`, `lib.sh` e `recover.sh` (em `deploy/scripts`) foram só consultados por pesquisa. Os achados que dependem deles (L5-01, L6-06, L5-14) estão marcados como plausíveis.
- **Migrations** de autenticação, OAuth e papéis (`apps/api/prisma/migrations`): não lidas neste dia; fazem parte do âmbito do dia 4 (dia 4 do calendário original), por isso ficam por cobrir aqui.
- **Frontend:** fora do âmbito deste dia (dia 3).
- **Execução:** nenhuma suite executada; a qualidade dos testes foi avaliada por leitura.

## 7. Recomendações por prioridade

1. Corrigir os três altos de backup-agent (L6-01, L6-02, L6-03) antes do próximo restauro real em produção, se houver um.
2. Confirmar o comportamento do driver `pg` com `host=` na query (L4-06) e fechar a guarda.
3. Corrigir L2-02 (auditoria no household errado) e L3-07 (restauro de acesso demasiado amplo), que tocam isolamento.
4. Alinhar a troca de palavra-passe com o ADR-0032 (L2-01) e acrescentar o teste de regressão (L2-12).
5. Decidir a política de falha de auditoria de backup (L2-03) e registá-la num ADR ou na documentação.

## 8. Notas

- A leitura não confirma que o código está em produção, nem que a configuração real corresponde ao código.
- Nenhum achado depende de dados pessoais reais; os exemplos usam valores de teste.
