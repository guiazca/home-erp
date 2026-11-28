# Backup e restauração (0.2.0)

Estado: implementado e testado em Docker local com dados fictícios. **Não validado no servidor OnPromise** (ver «Por validar no servidor»).

## Arquitetura

```
Browser → web (nginx) → api ──HTTP interno + token──> backup-agent ──> postgres
                                                          │  └─ volume de ficheiros (rw)
                                                          └─ /backups/default  (bind do anfitrião)
```

- **Sem socket Docker em lado nenhum.** O `backup-agent` liga-se ao PostgreSQL pela rede interna `backend` (`pg_dump`, `pg_restore`, `psql`) e monta apenas: o volume de ficheiros (leitura/escrita, necessária para restaurar), o seu volume de estado e o diretório de destino. Não vê outros serviços do OnPromise.
- Corre como uid 1000 (o mesmo da API, para os ficheiros restaurados serem legíveis por ela), sem capacidades Linux, `no-new-privileges`, raiz só de leitura, `pids_limit`/`mem_limit`.
- Só está na rede `backend` (interna, sem saída). Nenhuma porta publicada. O contentor `web` não o alcança; a API fala com ele com `Authorization: Bearer <BACKUP_AGENT_TOKEN>` (comparação em tempo constante).
- **Sem shell arbitrária:** o serviço só executa 4 scripts fixos (`backup.sh`, `verify-backup.sh`, `restore-isolated.sh`, `restore-live.sh`), com argumentos em vetor, sem shell, com um ambiente mínimo (sem o token do serviço).
- **Sem caminhos livres:** a interface só escolhe um *id* de destino. Os destinos são `BACKUP_DESTINATIONS` (por omissão `default=/backups/default`), validados no arranque (absolutos, normalizados, sem `..`). Um destino só é utilizável se existir, for gravável **e for um ponto de montagem** (senão os backups ficariam no contentor). Nomes de backup só aceitam `home-erp[-prerestore]-AAAAMMDDTHHMMSSZ`.
- **Quem pode:** apenas o **administrador da instância** (o primeiro utilizador registado, papel OWNER/ADMIN). O registo da aplicação é aberto (qualquer pessoa na LAN cria conta), por isso o papel de proprietário do *próprio* agregado não chega: backup e restauro afetam a instância inteira. Restaurar exige a frase `RESTAURAR <nome>` e a palavra-passe do utilizador.
- **Concorrência:** uma só operação de cada vez (409 na API; `flock` entre processos, também contra o `recover.sh`).
- **Agendamento:** vive no serviço (diário/semanal, hora no fuso `BACKUP_TZ`, omissão `Europe/Lisbon`); não depende de browser. Os horários perdidos com o serviço parado dão uma só execução ao arrancar. Se o relógio do servidor recuar, o agendamento recomeça a contar da hora atual.
- **Segredos mínimos:** ficheiro de ambiente próprio (ver «Instalação»); verificado por teste na configuração efetiva do Compose e no ambiente do contentor.
- **Estado fora da base:** configuração, histórico e registos (sanitizados: segredos, URLs com credenciais e Bearer são mascarados) ficam no volume `<projeto>-agent`, por isso sobrevivem a um restauro.
- **Fim de um restauro:** quando a manutenção do serviço de backup termina, a API **continua em manutenção cerca de 16 a 20 s**, até o *pool* de ligações voltar a servir (o restauro termina-as à força). Há um limite de **45 s**: se as ligações não recuperarem, a manutenção termina na mesma e o registo da API fica com `maintenance_renewal_failed`. Não é preciso reiniciar nada; se esse erro aparecer e os pedidos continuarem a falhar, ver o estado do PostgreSQL.

## Correspondência base ↔ ficheiros

O *dump*, as contagens, as migrations e a lista dos originais saem do **mesmo *snapshot*** do PostgreSQL, por isso uma escrita durante o backup não os desencontra. Os ficheiros são arquivados **depois** desse instante: cada linha de `file_objects` no *dump* já tem o ficheiro no disco, e um ficheiro importado entretanto pode ficar a mais, ou incompleto, no arquivo sem o fazer falhar: o `tar` avisa que algo mudou (código 1), e quem decide é a conferência dos originais referidos pelo *dump*. Os erros do `tar` (código 2 ou superior) fazem falhar o backup. A conferência lê o arquivo mais uma vez e custa cerca de 0,8 ms por ficheiro (medido: 5 000 ficheiros, backup de ~1 s para ~5 s, num Mac arm64). No fim, o SHA-256 de cada original é conferido **dentro do arquivo**. O restauro volta a conferi-los com `file_objects`.

**Um original em falta ou alterado faz falhar o backup**, sem criar conjunto nem apagar os anteriores. Enquanto o ficheiro não for reposto, **os backups normais continuam a falhar** e as alterações à base não ficam em backups novos: é preciso olhar para o histórico de backups. O **backup de segurança** (`prerestore`) é a exceção: guarda o que existe, escreve um aviso no registo, marca o `INFO.txt` com `originals_damaged=<n>` e **não passa o ensaio**; assim não impede o restauro, que pode ser a forma de recuperar o ficheiro.

⚠️ **Nenhum caminho de restauro suportado aceita um backup de segurança incompleto**, mesmo que a base de dados nele esteja boa: tanto a interface como o `recover.sh` ensaiam primeiro, e o ensaio recusa-o. No ecrã aparece como **«Incompleto: não restaurável»**, com «Restaurar…» desativado, e o histórico das operações que o usaram diz o mesmo; a API recusa o restauro antes de criar a operação; os registos do restauro que o cria, do «Verificar» e do `recover.sh` avisam que não é restaurável. Recuperar dados dele é um trabalho manual, não documentado nem testado. Um restauro posterior com êxito pode apagar cópias `pre_restore` mais antigas deixadas no servidor ([regras](#fluxo-de-um-restauro)). **Antes de restaurar com um original danificado, copiar o volume de ficheiros inteiro e todas as bases.**

«Verificar» continua a conferir só o manifesto e a leitura do *dump* e do arquivo: **só o «Ensaiar restauro» prova que um backup restaura.** Backups feitos por versões anteriores a esta correção podem ter sido declarados com êxito sem serem restauráveis.

## Retenção

Corre só depois de um backup regular com êxito. **Só contam** os conjuntos regulares **completos**, com originais intactos e com data que não seja posterior à do backup atual. Ficam os `N` mais recentes **e o mais recente que passou um ensaio de restauro**, mesmo que seja mais antigo (por isso podem ficar `N+1`).

O conjunto acabado de criar conta para os `N` e **nunca é apagado**. **Não contam nem são apagados:** os de segurança (`prerestore`), conjuntos incompletos (com um ficheiro em falta ou vazio), pastas com data futura, com originais danificados ou com outros nomes. Pastas assim **acumulam-se**: apagá-las é uma decisão manual. Se o relógio do servidor tiver estado adiantado, os conjuntos desse período ficam fora da retenção.

Um ensaio com êxito grava o ficheiro `REHEARSED` no conjunto. Só o retira uma prova de que **o próprio conjunto está mau**: ficheiro em falta ou diferente do manifesto (no «Verificar» ou no ensaio), originais danificados, ou contagens ou ficheiros restaurados diferentes. Uma falha do ambiente (disco cheio, interrupção, `pg_restore` que falha) ou uma recusa de compatibilidade **mantêm a marca**. A marca diz que o conjunto **já passou** um ensaio, não que continua íntegro nem compatível com a versão instalada: **ensaiar de vez em quando** os conjuntos que se quer garantir e manter cópias fora da pasta da retenção. Se o destino não permitir escrever a marca, o ensaio avisa e a retenção não o protege. O `recover.sh` bloqueia **outros backups (e a sua retenção) e outros restauros** durante toda a recuperação, ensaio incluído, para que um backup agendado não apague o conjunto escolhido; «Verificar» e «Ensaiar restauro» continuam possíveis. A regra está em `plan_retention` (`deploy/scripts/lib.sh`), e o ecrã usa a mesma regra; um teste compara as duas.

## Compatibilidade backup ↔ aplicação

Cada backup novo (`meta=2` em `INFO.txt`) traz a versão da aplicação, `schema_count`/`schema_latest` e `migrations.txt` (migrations Prisma aplicadas, coberto pelo manifesto SHA-256). **A decisão não se apoia na versão semântica nem só nos metadados:** o ensaio isolado e o restauro (`compat-cli`, a partir de `restore-isolated.sh`/`restore-live.sh`) leem as migrations da base **restaurada do próprio dump** e comparam-nas com as da base de destino.

| Situação | Resultado |
| --- | --- |
| Esquema igual, metadados coerentes | compatível |
| Esquema igual, versão da aplicação mais recente que a instalada | exige reconhecimento `newer-version` |
| Backup **sem metadados** (anterior à 0.2.0) | exige reconhecimento `legacy` (a compatibilidade é apurada só pelo dump) |
| Esquema do backup **mais recente** que o da aplicação | **recusado sempre** (atualizar a aplicação primeiro) |
| Histórico divergente, migrations falhadas/ausentes, metadados ≠ dump | **recusado sempre** (a divergência só se deteta com as tabelas no destino) |
| Esquema do backup **mais antigo** | só por `recover.sh --allow-older-schema` no anfitrião; **o restauro não altera o esquema** — depois é preciso reiniciar a API (o entrypoint aplica `migrate deploy`). Não há migração automática nem testada de dados antigos |
| Base de destino sem tabela de migrations | só por `recover.sh --allow-empty-target`. **O esquema do destino é desconhecido: não se aplicam as recusas por esquema mais recente, antigo ou divergente, nem o aviso de versão mais recente.** Para as manter, aplicar antes as migrations ([Arranque recusado](#arranque-recusado)) |

A interface só oferece os reconhecimentos `legacy` e `newer-version`; `older-schema` e `empty-target` são recusados pela API e pelo serviço. A recusa acontece no ensaio, **antes** do bloqueio, do backup de segurança e de qualquer alteração.

**Volumes deixados por versões anteriores.** Até esta correção, cada ensaio corrido **no anfitrião** (`restore-isolated.sh`) deixava um volume Docker anónimo com a **base restaurada completa**. A correção não apaga os que já existem. O ensaio pelo ecrã não é afetado: usa uma pasta temporária dentro do serviço.

Para os identificar, **sem apagar nada**:

1. Listar só volumes **anónimos** sem uso (nome de 64 carateres hexadecimais): `docker volume ls -q --filter dangling=true | grep -E '^[0-9a-f]{64}$'`. **Volumes com nome ficam de fora**: um volume com nome sem uso pode ser a base ou os ficheiros de uma instalação parada.
2. Para cada um, ver a data (`docker volume inspect -f '{{.CreatedAt}}' <volume>`) e confirmar que corresponde a um ensaio.
3. Confirmar o conteúdo **só em leitura**: `docker run --rm --network none -v <volume>:/v:ro postgres:17-bookworm sh -c 'cat /v/PG_VERSION; grep -aqw restore /v/global/1262 && echo base-restore'`. Um ensaio mostra a versão e `base-restore` (a base temporária do ensaio chama-se `restore`).
4. **Só então** apagar esse volume pelo nome (`docker volume rm <volume>`). **Em caso de dúvida, guardar. Nunca `docker volume prune`.**

**Quando a limpeza não corre:** com `kill -9` ao guião, ou se o terminar no instante em que o contentor está a ser criado, podem ficar o contentor e o volume. O contentor tem a etiqueta `home-erp.rehearsal`: `docker ps -a --filter label=home-erp.rehearsal`.

## Fluxo de um restauro

1. verificar integridade (manifesto SHA-256, `pg_restore --list`, `tar`);
2. **ensaio isolado**: PostgreSQL temporário (socket local, sem rede) + contagens + SHA-256 dos ficheiros;
3. **bloqueio**: a API devolve 503 a tudo (bandeira num volume partilhado, só leitura na API) e a geração periódica de cobranças pára. Num restauro pelo ecrã, o serviço **espera que a API confirme** que vê este bloqueio e que **não tem escritas em curso** (pedidos já em tratamento e cobranças a ser geradas; um pedido conta até o servidor fechar a resposta, mesmo que o cliente tenha desistido). Sem essa confirmação ao fim de **60 s** (`MAINTENANCE_DRAIN_TIMEOUT_MS`), ou com a API sem resposta ou numa versão que não a dê, o restauro **desiste**: não faz backup de segurança, não altera nada e retira o bloqueio (o registo da operação diz a razão). Se a desistência se repetir sem razão aparente, reiniciar o contentor `api`. Nas suas operações, o serviço **só retira o bloqueio que ele próprio criou**: se entretanto aparecer outro (por exemplo, de um `recover.sh`), o restauro pelo ecrã não começa ou desiste sem lhe tocar (a limpeza manual do bloqueio, pedida com a frase de confirmação, retira qualquer um). Se o serviço for reiniciado durante a espera, a operação fica «Requer atenção» com o bloqueio mantido, como num restauro interrompido depois de bloquear. O endereço da API é `http://api:3333` (`BACKUP_API_URL` no ficheiro de ambiente do serviço, só se for outro);
4. **backup de segurança** do estado atual (`home-erp-prerestore-…`, nunca apagado pela retenção; fica marcado como incompleto se houver originais em falta ou alterados);
5. restaurar para uma base **nova**, conferir contagens; extrair ficheiros para uma pasta de preparação e conferir SHA-256;
6. trocar: a base atual passa a `<db>_pre_restore_<data>` e a nova toma o nome; ficheiros atuais vão para `.pre-restore-<data>`;
7. verificação final; se falhar, **rollback** automático (código 2). O código 2, que retira o bloqueio, só se dá depois de o servidor **confirmar** que o estado anterior está de volta. Se o rollback falhar ou o PostgreSQL não responder, o sistema fica bloqueado (`needs_attention`, código 3). Uma consulta que falha nunca é lida como «a base não existe».

### Acessos depois de um restauro (D12)

Um backup devolveria o acesso a quem o perdeu depois dele. Antes da troca, o
restauro **reconcilia** a base restaurada com o estado que vai substituir
(`reconcile-access.sql`). Regra: **ninguém sai com mais acesso do que tinha
imediatamente antes, nem do que tinha no backup.**

| O quê | Resultado |
| --- | --- |
| Acesso retirado num dos lados | Retirado |
| Só leitura num dos lados | Só leitura |
| Conta desativada num dos lados | Desativada |
| Palavra-passe | A **atual**: uma antiga ou comprometida não volta. Se o estado atual estiver comprometido, repor com o [comando de recuperação](10-registo-de-utilizadores.md) |
| Registo público | **Fechado** |
| Sessões, recuperações e convites pendentes | Terminados: todos entram de novo |
| Ligação que o estado atual não conhece | **Bloqueada** até revisão |
| Estado atual ilegível ou base em falta | **Só o administrador entra**; os restantes ficam bloqueados até revisão |
| Falha ao reconciliar | O restauro não avança; nada é alterado |

O administrador é o atual, se a conta existir no backup; senão, o do backup
(com a palavra-passe do backup, se a atual for desconhecida). Os bloqueios ficam
na auditoria. **Depois de restaurar:** rever em Família → Acessos. Contas de
outro household, ou desativadas, revêem-se no servidor:

```bash
docker compose -f compose.prod.yaml exec api node dist/cli/restore-access.js          # lista
docker compose -f compose.prod.yaml exec api node dist/cli/restore-access.js <email>  # repõe um
```

⚠️ **Limites.** (1) Um backup **mais antigo** do que o acesso por household
(`--allow-older-schema`) não permite retirar por household: as contas a bloquear
são **desativadas** por inteiro. (2) Um backup anterior à 0.2.0 não tem a
definição do registo: **fechá-lo à mão** depois. (3) Um **rollback para a 0.3.0**
usa os scripts da 0.3.0, que **não reconciliam nada**: rever os acessos à mão, e,
**antes**, guardar as cópias de recuperação ([abaixo](#antes-de-voltar-à-030-ou-anterior)).
(4) A reconciliação protege acessos, não o resto dos dados: titulares, pessoas e
valores voltam ao momento do backup.

O backup de segurança de uma recuperação por `recover.sh` já é feito com as
escritas bloqueadas. Um bloqueio deixado por uma falha anterior só é retirado por
um restauro que termine com sucesso. No serviço, se o script do restauro real for
morto (por exceder o tempo limite, por exemplo), o bloqueio mantém-se; se o backup
de segurança falhar ou for morto, antes de qualquer alteração, o serviço retira o
bloqueio. Com o bloqueio ativo, o backup **agendado** é ignorado.

A troca marca **antes** de mudar os nomes as duas bases, a que é posta de lado e a restaurada, como pertencendo a um restauro por terminar. Só a verificação final retira a marca à base em uso e passa a cópia a **substituída por um restauro concluído**. Um restauro seguinte apaga apenas cópias com esta segunda marca, e só se o que ele substituiu tinha uma instalação (nunca depois de restaurar por cima de uma base vazia). A pasta `.pre-restore-<data>` só é apagada **junto com** a cópia da base da mesma data: se essa cópia já não tiver esse nome (reposta, renomeada ou apagada à mão), a pasta nunca é apagada. **Nunca são apagadas automaticamente:** cópias de um restauro por terminar; as feitas por versões anteriores a esta regra; tudo o que for substituído enquanto existir uma cópia por terminar, ou quando a própria base substituída está marcada como por terminar; e as bases `<db>_failed_*` de outras execuções. Um corte também pode deixar `<db>_restore_<data>` (uma cópia dos dados do backup), `<db>_empty_<data>` (criada pelos comandos de recuperação), pastas `.restore-staging-<data>` e, se o corte for entre as duas remoções, uma pasta `.pre-restore-<data>` cuja base já foi apagada. Também ficam. Acumulam-se: apagá-las é uma decisão manual. ⚠️ **A data não prova a que cópia pertencem os ficheiros de uma pasta** ([Restauro interrompido](#restauro-interrompido)): uma pasta pode guardar o único exemplar de um ficheiro de uma cópia com outra data. A limpeza automática descrita acima também não compara o conteúdo do que apaga com outras cópias. Para libertar espaço à mão, só apagar o que esteja **comprovadamente** íntegro noutro sítio, ou que se saiba não ser preciso, base e **cada ficheiro** incluídos; em dúvida, não apagar. Não há um procedimento ensaiado para essa comprovação. Os comandos são `DROP DATABASE homeerp_pre_restore_<data>` e `rm -r .pre-restore-<data>`, um de cada vez, por decisão do proprietário.

## Antes de voltar à 0.3.0 (ou anterior)

⚠️ **Um restauro concluído pelos *scripts* da 0.3.0 apaga todas as cópias de recuperação anteriores:** as bases `<base>_pre_restore_<data>` e `<base>_failed_<data>` e as pastas `.pre-restore-*` do volume de ficheiros. Só ficam as do próprio restauro. Isso inclui o restauro feito durante um *rollback*. Nada do que se diz noutras secções sobre cópias que não são apagadas vale para essas versões.

Antes do *rollback*, na pasta `deploy/`, com **todas as variáveis da instalação** exportadas ([lista](#arranque-recusado)):

**1. Parar o que escreve**, deixando o PostgreSQL: `docker compose -f compose.prod.yaml stop web api backup-agent`.

**2. Guardar o volume de ficheiros fora dele e conferir a cópia.** O comando só termina com `COPIA CONFERIDA` se o arquivo corresponder ao volume. Sem essa linha, **não fazer o rollback**. `<projeto>` é o nome do projeto Compose, `home-erp` se `COMPOSE_PROJECT_NAME` não estiver definida: **confirmar com `docker volume ls` que `<projeto>-files` é o volume desta instalação.** `<pasta>` é um caminho absoluto, fora do repositório e das pastas de backups, com espaço suficiente; o arquivo tem dados sensíveis.

```bash
docker volume inspect <projeto>-files >/dev/null && docker run --rm -v <projeto>-files:/data:ro -v <pasta>:/out postgres:17-bookworm sh -c \
  'umask 077 && test -n "$(ls -A /data)" && test ! -e /out/ficheiros-antes-do-rollback.tar.gz && tar czf /out/ficheiros-antes-do-rollback.tar.gz -C /data . && tar dzf /out/ficheiros-antes-do-rollback.tar.gz -C /data && echo COPIA CONFERIDA'
```

Sem a linha de confirmação: o volume com esse nome não existe (o Docker diz qual), está vazio, já há um arquivo com esse nome na pasta (de uma tentativa anterior, que pode estar incompleto: conferir o que é e dar-lhe outro nome), ou a cópia falhou. Uma instalação com utilizadores que já arrancou nesta versão nunca tem o volume vazio.

**3. Pôr as bases de cópia fora do formato que a 0.3.0 apaga.** Listar:

```bash
docker compose -f compose.prod.yaml exec postgres psql -U <utilizador> -d postgres -At \
  -c "select datname from pg_database where datname ~ '_(pre_restore|failed)_[0-9]{8}T[0-9]{6}Z$' order by 1"
```

Para **cada** nome listado, na base `postgres`, trocar `_pre_restore_` por `_guardada_`, ou `_failed_` por `_guardada_falhada_`: `ALTER DATABASE "<nome>" RENAME TO "<nome novo>";`. Repetir a listagem: **tem de vir vazia**. Os dados não são copiados nem alterados. Com o nome novo, também os *scripts* desta versão deixam de as ver, na verificação de um [restauro interrompido](#restauro-interrompido) inclusive.

**4. Fazer o rollback**, com os comandos do [documento 18](18-atualizacao-e-rollback.md#rollback). Guardar o arquivo do passo 2 até confirmar que nada do que lá está faz falta. Repor ficheiros a partir dele é um trabalho manual, sem procedimento ensaiado.

## Instalação / atualização (OnPromise)

Nada disto foi feito pelo desenvolvimento; é o procedimento a seguir quando o proprietário decidir.

1. Segredos: `./scripts/add-agent-token.sh` (instalação existente) ou `gen-secrets.sh` (nova). Cria o ficheiro **próprio** do serviço, `.env.backup-agent` (`BACKUP_AGENT_ENV_FILE`), só com `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` e `BACKUP_AGENT_TOKEN`; o `.env` da API recebe o mesmo token. O serviço **nunca** vê `SESSION_SECRET` nem `DATABASE_URL`. Com Infisical: sub-pasta `/home-erp/backup-agent` e o modelo `home-erp-backup-agent.env.tmpl` (ver `deploy/infisical/README.md`).
2. Criar o diretório de destino e dar-lhe ao uid 1000: `mkdir -p /srv/backups/home-erp && chown 1000:1000 /srv/backups/home-erp` (ou definir `BACKUP_HOST_DIR`). **Idealmente outro disco/máquina montado**; um destino no mesmo disco não protege de uma falha do disco.
3. Imagens: `backup-agent-0.2.0` (publicação manual pelo workflow; ou `-f compose.build.yaml`). `HOME_ERP_VERSION=0.2.0 docker compose -f compose.prod.yaml up -d`.
4. Aceder a Configurações → Backup e restauração; confirmar «Destino utilizável»; **Backup agora**; **Verificar**; **Ensaiar restauro**.
5. Definir agendamento e retenção.

## Recuperação sem a API (nem o serviço)

Se a API não arranca ou o serviço está parado, a partir do anfitrião, com o Postgres a correr:

```bash
cd deploy
# se o projeto não for «home-erp»: export COMPOSE_PROJECT_NAME=<projeto> (o recover.sh não aceita -p)
ENV_FILE=… BACKUP_AGENT_ENV_FILE=… ./scripts/recover.sh default home-erp-AAAAMMDDTHHMMSSZ
# pede «RESTAURAR <nome>»; corre um contentor descartável com a imagem do backup-agent
```

Faz: **parar a API** → verificar → ensaio isolado → backup de segurança → restauro com bloqueio (`--maintenance`). Só precisa de Docker e do PostgreSQL a correr. Depois da confirmação escrita, o `recover.sh` para a API e **só continua se confirmar que parou**; se não conseguir, termina sem alterar os dados. **A API fica parada**, com êxito ou com falha: no fim, `docker compose -f compose.prod.yaml up -d --wait`, com as mesmas variáveis. A confirmação não abrange o que for escrito à mão (por exemplo, um comando corrido dentro de um contentor) nem uma segunda API fora desta `compose`. Também não garante que o PostgreSQL já terminou uma instrução que uma API parada à força lhe tinha enviado: essa escrita nunca foi confirmada a ninguém. Se o volume do PostgreSQL se perdeu, ver [Arranque recusado](#arranque-recusado).

Se o serviço morreu a meio de um restauro **depois de bloquear as escritas** (durante a verificação e o ensaio ainda não há bloqueio): as escritas ficam bloqueadas e, enquanto o bloqueio durar, a aplicação mostra apenas «Em manutenção». Repetir o restauro com `recover.sh`, do mesmo backup ou de um `prerestore` **completo** (um `prerestore` incompleto é recusado pelo ensaio). Nesta recuperação, o bloqueio sai com um restauro que termine com sucesso. **Não está garantido que a repetição resolva todos os casos** (BKP-011, por corrigir): antes de repetir, copiar o volume de ficheiros e todas as bases, cópias incluídas.

### Arranque recusado

Numa instalação que já tinha dados, a API **não arranca** se a base estiver em falta, sem tabelas ou sem utilizadores: não a cria, não corre migrations, não abre o registo e não recupera nada sozinha. Também não arranca se não conseguir consultar o PostgreSQL, nem, com a base sem utilizadores, se não conseguir ler o volume de ficheiros (com utilizadores arranca e avisa). O registo do contentor `api` começa por `[arranque] PARADO` e diz o que encontrou. Como o contentor volta a tentar, a mensagem repete-se; o `web` não arranca ou, se já estava a correr, responde 502 ([ADR-0026](../decisions/ADR-0026-lost-database-startup.md)).

Sabe que a instalação tinha dados pela marca `.home-erp-installation` no volume de ficheiros, ou por qualquer outro conteúdo desse volume. A marca é escrita no arranque com utilizadores, no registo de um utilizador e no fim de um restauro verificado. Não entra nos backups. **Voltar a imagens anteriores a esta versão retira a proteção.**

**Não apagar volumes.** Todos os comandos correm na pasta `deploy/`, os do Compose sempre com `-f compose.prod.yaml`, e todos com **as mesmas variáveis da instalação** exportadas: `ENV_FILE`, `BACKUP_AGENT_ENV_FILE`, `HOME_ERP_VERSION`, e também as que a instalação defina entre `HOME_ERP_IMAGE`, `HOME_ERP_API_IMAGE_DIGEST`, `BACKUP_HOST_DIR`, `BACKUP_TZ`, `WEB_BIND` e `WEB_PORT`; e `COMPOSE_PROJECT_NAME` se o projeto não for `home-erp`. Uma variável em falta toma o valor por omissão do `compose.prod.yaml`: sem `HOME_ERP_VERSION`, uma versão antiga; sem `BACKUP_HOST_DIR`, outra pasta de backups. **O `recover.sh` não aceita `-p`:** só conhece o projeto pela variável `COMPOSE_PROJECT_NAME` e, sem ela, atua sobre `home-erp`. **Confirmar o nome do projeto que ele mostra antes de escrever a confirmação.**

**1. Parar o que continua a correr**, deixando só o PostgreSQL: `docker compose -f compose.prod.yaml stop web api backup-agent`. A API volta a tentar sozinha, e um backup agendado sobre uma base sem utilizadores conta para a retenção, que pode acabar por apagar os conjuntos bons.

**2. Perceber onde estão os dados**, com `docker volume ls` e com a lista das bases e das suas marcas:

```bash
docker compose -f compose.prod.yaml exec postgres psql -U <utilizador> -d postgres \
  -c "select datname, shobj_description(oid, 'pg_database') as marca from pg_database order by 1"
```

| Situação | O que fazer |
| --- | --- |
| Um dos volumes foi trocado, ou o PostgreSQL usa outro (volume renomeado ou reapontado) | Corrigir a configuração e voltar a subir. Não há nada a restaurar |
| Há uma cópia `<base>_pre_restore_<data>` **sem a marca de substituída** (de um restauro por terminar, ou sem marca) | Pode ser a única com os dados atuais. Correr `./scripts/recover.sh <destino> <backup>` **antes** do passo 3: para sem alterar dados e escreve os comandos. Seguir [Restauro interrompido](#restauro-interrompido) |
| Só há cópias marcadas como **substituídas** por um restauro concluído | O `recover.sh` **não para** por causa delas: restaura o backup, e um restauro seguinte pode apagá-las. **Antes**, dar um nome fora do formato às que quer guardar (ver abaixo) |
| Não há nenhuma cópia que interesse | Restaurar um backup (passo 3) |

**Um nome de projeto errado não é detetado:** muda os **dois** volumes, e a API arranca como instalação nova, **com o registo aberto**. Se uma instalação conhecida pedir o primeiro registo, parar e confirmar o nome do projeto antes de fazer qualquer outra coisa.

**Guardar uma cópia:** na base `postgres`, `ALTER DATABASE "<cópia>" RENAME TO "<base>_guardada_<data>";`. Com outro nome, nenhum restauro a apaga, nem a pasta `.pre-restore-<data>` com a mesma data (que pode não ter os ficheiros dessa cópia, ver [Restauro interrompido](#restauro-interrompido)), e pode ser consultada mais tarde; apagá-la, só nas condições descritas para [libertar espaço](#fluxo-de-um-restauro). **Passar a usar uma cópia diretamente, sem restauro, não é um procedimento suportado:** ficariam o bloqueio de escritas que houvesse, os ficheiros por repor no volume e os acessos por reconciliar (voltariam as sessões, os convites e os acessos que a cópia tinha).

Se a base estiver **fechada a ligações**, o passo 3 falha. Reabri-la primeiro, na base `postgres`: `ALTER DATABASE "<base>" WITH ALLOW_CONNECTIONS true;` (não altera dados), e voltar a ver a tabela acima. **Não usar o `recover.sh` só para a reabrir:** depois da confirmação, se não encontrar razão para parar, segue com o restauro completo.

**3. Restaurar um backup.** Primeiro, **aplicar as migrations à mão**, num contentor descartável da API. Cria a base se faltar; a API continua parada e o registo fechado:

```bash
docker compose -f compose.prod.yaml run --rm --no-deps --entrypoint node_modules/.bin/prisma api \
  migrate deploy --schema prisma/schema.prisma
```

Depois, `./scripts/recover.sh <destino> <backup>`, **sem opções**. Com as tabelas criadas, a compatibilidade do esquema é verificada e o backup de segurança é possível (inclui os ficheiros na raiz do volume, **não** as pastas `.pre-restore-*` nem `.restore-staging-*`). **Não saltar este passo para usar `--allow-empty-target`:** sobre uma base sem tabelas o esquema do backup **não é comparado** com o do sistema, e um backup mais recente ou divergente seria aceite. Se o `recover.sh` pedir um reconhecimento (`--allow-older-schema`, `--accept-newer-version`), ver a [compatibilidade](#compatibilidade-backup--aplicação). No fim, `docker compose -f compose.prod.yaml up -d --wait`.

Neste caminho o estado atual não tem contas, por isso **só o administrador entra, com a palavra-passe que tinha no backup**; as outras contas ficam bloqueadas até as rever ([acessos](#acessos-depois-de-um-restauro-d12)), e o registo fica fechado. Os ficheiros que estavam na raiz do volume ficam no backup de segurança dessa recuperação e numa pasta `.pre-restore-<data>`: os mais recentes do que o backup restaurado **não voltam ao volume**.

**Servidor novo** (os dois volumes novos): arranca como uma instalação nova, **com o registo aberto**; fazer o restauro antes de a expor. **Começar do zero** num servidor já usado exige um volume de ficheiros novo; não há opção que contorne a recusa.

**Limites:** perdidos os dois volumes, nada distingue o caso de um servidor novo; e uma instalação anterior a esta versão, sem nenhum ficheiro, que perca a base antes de arrancar uma vez com ela intacta, ainda parece nova.

### Restauro interrompido

Um corte (PostgreSQL, contentor ou máquina) pode deixar a base fechada a ligações, em falta, ou já trocada com os ficheiros por trocar. Repetir o restauro com `recover.sh`. Nele, antes de qualquer outro passo e com quaisquer opções, o estado é verificado:

| O que encontra | O que faz |
| --- | --- |
| Base fechada a ligações | Reabre-a, sem alterar dados, para que o backup de segurança e os acessos atuais possam ser lidos; **o restauro continua**, salvo se uma das linhas abaixo o parar |
| Base com uma instalação, sem cópias por terminar | Segue o procedimento normal |
| Base com uma instalação e uma cópia por terminar, ou a própria base marcada como por terminar | Avança com um **AVISO**; não marca nem apaga nenhuma cópia |
| Base em falta ou vazia, com cópias que nenhum restauro concluído substituiu | **Para** antes do backup de segurança. Mantém ou cria o bloqueio de escritas (código 3) |
| Não consegue consultar o PostgreSQL nesta verificação | Para, com o bloqueio |

Se o PostgreSQL deixar de responder mais tarde, antes de o restauro ter alterado alguma coisa, este sai com o código 1 e o bloqueio que criou é retirado. Num restauro **pelo ecrã** a verificação só corre no restauro real, depois do ensaio e do backup de segurança. Se parar, o bloqueio fica e o ecrã mostra apenas «Em manutenção», **sem as instruções**: estas ficam no registo da operação, nos ficheiros do serviço (pasta `logs` de `/data/agent`, no contentor `backup-agent`). Repetir com o `recover.sh` mostra-as no terminal. Um restauro pelo ecrã que só tenha um aviso termina com êxito, e o aviso fica apenas nesse registo.

Numa base que devia ter dados, **não usar `--skip-safety-backup` nem `--allow-empty-target`** sem perceber primeiro porque são pedidos.

**Quando para**, a mensagem lista as cópias e o estado de cada uma, e escreve os comandos para repor uma. Se não houver cópia por terminar, usam a mais recente; se a cópia por terminar for a mais recente, usam essa. Se houver cópias **mais recentes** do que a cópia por terminar, ou **mais do que uma** por terminar, os comandos trazem `<cópia escolhida>`: é preciso compará-las e escolher. **Confirmar sempre que é a certa.** Para comparar uma cópia fechada a ligações, reabri-la com `ALTER DATABASE "<cópia>" WITH ALLOW_CONNECTIONS true;`. ⚠️ **A data no nome de uma pasta `.pre-restore-<data>` é a do restauro que a criou:** a pasta guarda o que estava no volume nesse momento, que pode pertencer a outra cópia. A pasta com a mesma data de uma cópia pode não existir, estar vazia ou não ter os ficheiros dela. O último comando marca a base reposta como **não verificada**: o restauro seguinte não apaga nada, e o que substituir nunca é apagado automaticamente. Normalmente isso fica como cópia por terminar, que mantém os restauros seguintes sem apagar, com aviso, até ser resolvida como se explica abaixo. Se já houver outra cópia por terminar, fica sem marca, e é essa outra que os mantém sem apagar. Depois, na pasta `deploy/`, com **todas as variáveis da instalação** exportadas ([lista](#arranque-recusado)):

1. parar o que escreve ou agenda: `docker compose -f compose.prod.yaml stop web api backup-agent`;
2. **antes de executar qualquer comando**, copiar **todas as bases** com o nome começado pelo da base em uso (as cópias incluídas, que podem ser o único sítio com os dados) e o volume de ficheiros inteiro, com as pastas começadas por ponto. ⚠️ **Confirmar que a cópia tem todas as bases:** uma base fechada a ligações, como a pode deixar um restauro interrompido, fica de fora do `pg_dumpall`, **que mesmo assim termina com êxito**. Essa base pode ser a única com os dados recentes. Para a copiar, reabri-la primeiro, na base `postgres`, com `ALTER DATABASE "<base>" WITH ALLOW_CONNECTIONS true;` (não altera dados): é o único comando a correr antes de copiar;
3. abrir o PostgreSQL com `docker compose -f compose.prod.yaml exec postgres psql -U <utilizador> -d postgres` e executar **todos** os comandos da mensagem: se houver uma base vazia, mudam-lhe o nome; depois devolvem o nome à cópia, reabrem-na e marcam-na como não verificada. **Não saltar o último (`COMMENT ON DATABASE`):** sem ele, uma cópia sem marca ou marcada como substituída passa por verificada, e o segundo restauro seguinte pode apagar a cópia com os dados repostos e os ficheiros que só estavam no volume;
4. confirmar onde estão os ficheiros do estado reposto, procurando **na raiz do volume e em todas as pastas `.pre-restore-*` e `.restore-staging-*`**, seja qual for a data. Podem estar na raiz (é o normal quando o corte foi entre as duas trocas de nome, antes de os ficheiros serem mexidos), na pasta com a data da cópia, numa anterior ou posterior, ou numa pasta `.restore-staging-<data>`, **e podem estar divididos**. Com a cópia da base reposta, o restauro não apaga essa pasta, mas também não junta os ficheiros: se faltarem no volume, o backup de segurança da repetição fica incompleto;
5. repetir o restauro e, no fim, `docker compose -f compose.prod.yaml up -d --wait`, que volta a pôr a correr a API, o `web` e o serviço de backup (e o agendamento).

**O `-f compose.prod.yaml` é obrigatório** nos comandos do Compose (com `-p <projeto>`, ou `COMPOSE_PROJECT_NAME` exportada, se o projeto não for `home-erp`; o `recover.sh` **só** lê a variável). Sem ele, o Docker Compose pode escolher o `compose.yaml` da raiz do repositório, que é o do ambiente de desenvolvimento.

**Quando avança com um aviso** (o corte foi depois da troca das bases), a cópia por terminar, se existir, pode ter dados mais recentes do que a base em uso. Os ficheiros desse estado podem estar na raiz do volume ou em qualquer pasta `.pre-restore-*` ou `.restore-staging-*`, e podem estar divididos. **O backup de segurança dessa repetição pode ficar incompleto** (é marcado como tal). Antes de repetir, copiar todas as bases, cópias incluídas, e o volume de ficheiros inteiro. Depois de confirmar o que a cópia contém, dar-lhe um nome fora do formato (por exemplo `<db>_guardada`); apagá-la só nas condições descritas [acima](#fluxo-de-um-restauro) para libertar espaço; a limpeza volta a funcionar, mas não abrange o que foi substituído entretanto.

Nada se recupera, renomeia ou apaga automaticamente. Se não se quiser repor nenhuma das cópias listadas, dar a cada uma sem a marca de substituída um nome fora do formato, para o restauro avançar. **Os outros casos de recuperação não convergente continuam por tratar** (BKP-011). Com a base em falta no início, não há cópia: a marca fica só na base restaurada, e a repetição que a substituir guarda-a como cópia por terminar. Os ficheiros que ficaram divididos não são juntados automaticamente. A cópia pode também continuar marcada como por terminar depois de um restauro com êxito, se o PostgreSQL falhar durante a limpeza, ou se uma base em falta no início for recriada por outro processo enquanto o restauro corre: o efeito é os restauros seguintes avisarem e não apagarem. Uma instalação vazia em que alguém já se registou conta como instalação, e a verificação não para (BKP-010, arranque); a pasta com os ficheiros que estavam no volume pode então vir a ser apagada. Do mesmo modo, um restauro que **a versão anterior** deixou a meio não tem marca: a cópia da base não é apagada, mas ficheiros que não chegaram a ser movidos podem ser apagados no segundo restauro seguinte. Nestes dois casos, **copiar o volume de ficheiros antes de restaurar**.

## Testes

| O quê | Onde | Resultado (2026-11-22) |
| --- | --- | --- |
| Unitários do serviço (destinos, nomes, retenção, agendamento, sanitização, concorrência, fases do restauro, HTTP/token) | `apps/backup-agent` | 70 passam |
| Unitários da API (admin da instância, proxy, manutenção, palavra-passe) | `apps/api/src/backup` | 17 passam |
| Compatibilidade (puro) | `apps/backup-agent/src/compat.spec.ts` | 11 passam |
| Integração em Docker isolado (`home-erp-test*`, dados fictícios) | `node scripts/test-backup-restore.mjs` | 136 verificações (inclui a secção 13: compatível, antigo, versão mais recente, esquema mais recente/antigo, metadados adulterados, `recover.sh` com reconhecimentos) e o isolamento dos segredos do agente: autorização; backup, verificação, ensaio; caminhos inválidos; concorrência (409 e `flock`); retenção; 4 tipos de corrupção; restauro com manutenção observada (503); rollback após troca; interrupção (`kill -9`) a meio de um backup; agendamento sem browser; `recover.sh` com API e serviço parados |
| Restauro que falha ou é cortado, em Docker descartável | `node scripts/test-restore-recovery.mjs` | corre o `restore-live.sh` e o `restore-full.sh` reais em modo direto, com falhas do PostgreSQL e cortes injetados em passos exatos; confirma o código de saída, o bloqueio, as marcas das cópias e que os dados e ficheiros mais recentes continuam a existir |
| Arranque sobre uma base perdida, em Docker descartável | `node scripts/test-boot-guard.mjs` | a imagem real da API, com o *entrypoint*, sistema de ficheiros só de leitura e um volume de ficheiros próprio: instalação nova, base esvaziada com a API a correr, sem utilizadores, sem tabelas, em falta, sem a marca mas com ficheiros, PostgreSQL parado e servidor novo |
| Backup de um só instante, em Docker descartável | `node scripts/test-backup-consistency.mjs` | corre o `backup.sh` real em modo direto com escritas e importações injetadas depois do *dump* e do arquivo, e em contínuo; originais alterados e em falta; backup de segurança incompleto; cada backup com êxito é ensaiado |

Defeitos encontrados e corrigidos por estes testes: rollback dos ficheiros falhava (lista apagada cedo demais); o estado de manutenção devolvia 503 (prefixo do caminho); o pool do Prisma não era refeito depois do restauro (a forma de o refazer então adotada causou depois a BKP-018); colisão de nome em dois backups no mesmo segundo; `$VAR»` mal interpretado no bash.

## Por validar no servidor real

- Backup/ensaio/restauro com os **dados reais** (volume, tempo, espaço) e com o Postgres real;
- permissões do bind `/srv/backups/home-erp` e disco/máquina externos;
- Infisical a entregar `BACKUP_AGENT_TOKEN`;
- fuso e hora do agendamento; restauro de um backup antigo (sem metadados) e de um backup de esquema mais antigo, com a aplicação real (só testado com migrations simuladas na base de teste);
- `recover.sh` com o Docker/Compose do servidor (Debian 13, amd64: a imagem foi construída e testada em arm64).

## Riscos e limitações conhecidas

- O serviço tem a palavra-passe da base e escrita no volume de ficheiros (necessário para restaurar). Alternativas mais restritas (utilizador PostgreSQL só com leitura para backups) não bastam para o restauro; manteve-se um só serviço mínimo em vez de privilégios sobre o Docker.
- Backups não são cifrados nem copiados para fora do servidor: é responsabilidade do proprietário.
- O ensaio isolado usa um PostgreSQL temporário **no contentor do serviço** (até 1 GB em `/tmp`); bases muito maiores exigem aumentar `tmpfs`.
- O restauro mantém a base e os ficheiros anteriores, o que duplica o espaço. Um restauro posterior só apaga alguns ([regras](#fluxo-de-um-restauro)); os restantes acumulam-se até serem apagados à mão.
- O registo da aplicação continua **aberto por omissão**; o administrador da instância pode fechá-lo (Configurações → Utilizadores). Um restauro **fecha** o registo (D12).
- **Não há desbloqueio pelo browser**: com o bloqueio ativo, a recuperação faz-se
  no servidor, com `recover.sh`.
- Se a base de destino já não existir, o restauro prossegue sem acessos atuais
  para reconciliar (regras da D12); essa recuperação foi ensaiada.
