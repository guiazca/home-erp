# Backup e restauração

Estado: implementado na 0.2.0 e alterado até à `main` de 13/12/2026 (ver [CHANGELOG](../../CHANGELOG.md), secção «Não lançado»). Testado em Docker local com dados fictícios. **Não validado no servidor OnPromise** (ver «Por validar no servidor»).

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
- **Sem caminhos livres:** a interface só escolhe um _id_ de destino. Os destinos são `BACKUP_DESTINATIONS` (por omissão `default=/backups/default`), validados no arranque (absolutos, normalizados, sem `..`). Um destino só é utilizável se existir, for gravável **e for um ponto de montagem** (senão os backups ficariam no contentor). Nomes de backup só aceitam `home-erp[-prerestore]-AAAAMMDDTHHMMSSZ`.
- **Quem pode:** apenas o **administrador da instância** (o primeiro utilizador registado, com papel OWNER do seu agregado; ADR-0035). O registo da aplicação é aberto (qualquer pessoa na LAN cria conta), por isso o papel de proprietário do _próprio_ agregado não chega: backup e restauro afetam a instância inteira. Restaurar exige a frase `RESTAURAR <nome>` e a palavra-passe do utilizador.
- **Concorrência:** uma só operação de cada vez (409 na API; `flock` entre processos, também contra o `recover.sh`).
- **Agendamento:** vive no serviço (diário/semanal, hora no fuso `BACKUP_TZ`, omissão `Europe/Lisbon`); não depende de browser. Uma execução perdida com o serviço parado corre uma vez ao arrancar.
- **Segredos mínimos:** ficheiro de ambiente próprio (ver «Instalação»); verificado por teste na configuração efetiva do Compose e no ambiente do contentor.
- **Estado fora da base:** configuração, histórico e registos (sanitizados: segredos, URLs com credenciais e Bearer são mascarados) ficam no volume `<projeto>-agent`, por isso sobrevivem a um restauro.

## Correspondência base ↔ ficheiros

O _dump_, as contagens, as migrations e a lista dos originais saem do **mesmo _snapshot_** do PostgreSQL, por isso uma escrita durante o backup não os desencontra. Os ficheiros são arquivados **depois** desse instante: cada linha de `file_objects` no _dump_ já tem o ficheiro no disco, e um ficheiro importado entretanto pode ficar a mais, ou incompleto, no arquivo sem o fazer falhar: o `tar` avisa que algo mudou (código 1), e quem decide é a conferência dos originais referidos pelo _dump_. Os erros do `tar` (código 2 ou superior) fazem falhar o backup. A conferência lê o arquivo mais uma vez e custa cerca de 0,8 ms por ficheiro (medido: 5 000 ficheiros, backup de ~1 s para ~5 s, num Mac arm64). No fim, o SHA-256 de cada original é conferido **dentro do arquivo**. O restauro volta a conferi-los com `file_objects`.

**Um original em falta ou alterado faz falhar o backup**, sem criar conjunto nem apagar os anteriores. Enquanto o ficheiro não for reposto, **os backups normais continuam a falhar** e as alterações à base não ficam em backups novos: é preciso olhar para o histórico de backups. O **backup de segurança** (`prerestore`) é a exceção: guarda o que existe, escreve um aviso no registo, marca o `INFO.txt` com `originals_damaged=<n>` e **não passa o ensaio**; assim não impede o restauro, que pode ser a forma de recuperar o ficheiro.

⚠️ **Nenhum caminho de restauro suportado aceita um backup de segurança incompleto**, mesmo que a base de dados nele esteja boa: tanto a interface como o `recover.sh` ensaiam primeiro, e o ensaio recusa-o. O **ecrã não mostra a marca**: aparece como outro backup de segurança. Recuperar dados dele é um trabalho manual, não documentado nem testado. Nenhum restauro apaga cópias `pre_restore` ou `.pre-restore-*` automaticamente. **Antes de restaurar com um original danificado, copiar o volume de ficheiros e a base.**

«Verificar» continua a conferir só o manifesto e a leitura do _dump_ e do arquivo: **só o «Ensaiar restauro» prova que um backup restaura.** Backups feitos por versões anteriores a esta correção podem ter sido declarados com êxito sem serem restauráveis.

## Compatibilidade backup ↔ aplicação

Cada backup novo (`meta=2` em `INFO.txt`) traz a versão da aplicação, `schema_count`/`schema_latest` e `migrations.txt` (migrations Prisma aplicadas, coberto pelo manifesto SHA-256). **A decisão não se apoia na versão semântica nem só nos metadados:** o ensaio isolado e o restauro (`compat-cli`, a partir de `restore-isolated.sh`/`restore-live.sh`) leem as migrations da base **restaurada do próprio dump** e comparam-nas com as da base de destino.

| Situação                                                                                                                              | Resultado                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Esquema igual, metadados coerentes                                                                                                    | compatível                                                                                                                                                                                                                    |
| Esquema igual, versão da aplicação mais recente que a instalada (SemVer, pré-lançamentos incluídos)                                   | exige reconhecimento `newer-version`                                                                                                                                                                                          |
| Esquema igual, versão do backup ou da instalação que **não é SemVer** (`stable`, `development`, um SHA, texto livre, versão em falta) | exige reconhecimento `unverified-version`: a interface mostra um alerta de que não foi possível determinar a compatibilidade das versões ([ADR-0028](../decisions/ADR-0028-unverified-version-acknowledgement.md))            |
| Backup **sem metadados** (anterior à 0.2.0)                                                                                           | exige reconhecimento `legacy` (a compatibilidade é apurada só pelo dump)                                                                                                                                                      |
| Esquema do backup **mais recente** que o da aplicação                                                                                 | **recusado sempre** (atualizar a aplicação primeiro)                                                                                                                                                                          |
| Histórico divergente, migrations falhadas/ausentes, metadados ≠ dump                                                                  | **recusado sempre**                                                                                                                                                                                                           |
| Esquema do backup **mais antigo**                                                                                                     | só por `recover.sh --allow-older-schema` no anfitrião; **o restauro não altera o esquema** — depois é preciso reiniciar a API (o entrypoint aplica `migrate deploy`). Não há migração automática nem testada de dados antigos |
| Base de destino sem tabela de migrations                                                                                              | só por `recover.sh --allow-empty-target`                                                                                                                                                                                      |

A interface só oferece os reconhecimentos `legacy`, `newer-version` e `unverified-version`; `older-schema` e `empty-target` são recusados pela API e pelo serviço. No `recover.sh`, cada reconhecimento é uma opção explícita: `--accept-legacy`, `--accept-newer-version`, `--allow-older-schema` e `--allow-empty-target`. A recusa acontece no ensaio, **antes** do bloqueio, do backup de segurança e de qualquer alteração.

A comparação de versões segue a precedência semver 2.0.0, pré-lançamentos incluídos (`0.4.0` é mais recente do que `0.4.0-alpha.0`). Se o registo mostrar «reconhecimento … IGNORADO», o pedido não se aplicou a este restauro e nada foi confirmado com ele.

**Versões que não são SemVer (BKP-017, decisão do proprietário, [ADR-0028](../decisions/ADR-0028-unverified-version-acknowledgement.md)):** quando não é possível comparar as versões, o restauro exige reconhecimento explícito antes de avançar. O reconhecimento não contorna o esquema, as migrations, os metadados nem a integridade dos originais, e vale só para o backup selecionado.

## Fluxo de um restauro

1. verificar integridade (manifesto SHA-256, `pg_restore --list`, `tar`);
2. **ensaio isolado**: PostgreSQL temporário (socket local, sem rede) + contagens + SHA-256 dos ficheiros;
3. **bloqueio**: a API devolve 503 a tudo (bandeira num volume partilhado, só leitura na API);
4. **backup de segurança** do estado atual (`home-erp-prerestore-…`, nunca apagado pela retenção; fica marcado como incompleto se houver originais em falta ou alterados);
5. restaurar para uma base **nova**, conferir contagens; extrair ficheiros para uma pasta de preparação e conferir SHA-256;
6. trocar: a base atual passa a `<db>_pre_restore_<data>` e a nova toma o nome; ficheiros atuais vão para `.pre-restore-<data>`;
7. verificação final; se falhar, **rollback** automático (código 2, estado anterior reposto). Se o próprio rollback falhar, o sistema fica bloqueado e precisa de intervenção manual (código 3, `needs_attention`). O código 3 sai também quando a base de destino desaparece a meio do restauro.

### Acessos depois de um restauro (D12)

Um backup devolveria o acesso a quem o perdeu depois dele. Antes da troca, o
restauro **reconcilia** a base restaurada com o estado que vai substituir
(`reconcile-access.sql`). Regra: **ninguém sai com mais acesso do que tinha
imediatamente antes, nem do que tinha no backup.**

| O quê                                      | Resultado                                                                                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Acesso retirado num dos lados              | Retirado                                                                                                                                                       |
| Só leitura num dos lados                   | Só leitura                                                                                                                                                     |
| Conta desativada num dos lados             | Desativada                                                                                                                                                     |
| Palavra-passe                              | A **atual**: uma antiga ou comprometida não volta. Se o estado atual estiver comprometido, repor com o [comando de recuperação](10-registo-de-utilizadores.md) |
| Registo público                            | **Fechado**                                                                                                                                                    |
| Sessões, recuperações e convites pendentes | Terminados: todos entram de novo                                                                                                                               |
| Ligação que o estado atual não conhece     | **Bloqueada** até revisão                                                                                                                                      |
| Estado atual ilegível ou base em falta     | **Só o administrador entra**; os restantes ficam bloqueados até revisão                                                                                        |
| Falha ao reconciliar                       | O restauro não avança; nada é alterado                                                                                                                         |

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
usa os scripts da 0.3.0, que **não reconciliam nada**: rever os acessos à mão
(BKP-012). (4) A reconciliação protege acessos, não o resto dos dados: titulares,
pessoas e valores voltam ao momento do backup.

Os comandos `docker compose -f compose.prod.yaml …` deste documento (incluindo `exec`) precisam de `HOME_ERP_VERSION` definida, no `.env` da pasta `deploy/` ou no shell; sem ela o Compose recusa-se a ler o ficheiro (BKP-014).

### BKP-012: Recuperação após rollback para versão anterior (0.3.0)

Quando se volta para a **0.3.0 ou anterior**, o restauro repõe o estado do backup
**sem reconciliação**. Isto significa que acessos revogados, sessões terminadas,
palavras-passe antigas e registo aberto podem regressar.

**Passos obrigatórios após restaurar para 0.3.0 ou anterior:**

1. **Palavra-passe:** se a palavra-passe do backup é desconhecida ou comprometida, repor:

   ```bash
   docker compose -f compose.prod.yaml exec api node dist/cli/restore-access.js
   ```

   Lista todas as contas e permite repor a palavra-passe de cada uma.

2. **Acessos:** revisar manualmente em **Família → Acessos** quem tem acesso a cada agregado.
   Bloquear ou remover acessos que não devem existir (os da época do backup).

3. **Registos:** em **Configurações → Utilizadores**, verificar se o registo deve estar aberto.
   O backup pode ter o registo **aberto**: fechar se não quiser permitir registos novos.

4. **Sessões:** todas as sessões terminadas no estado atual regressam como ativas. Fazer logout
   e login novamente para renovar a sessão após a restauração.

Nenhuma destas etapas é automática na 0.3.0. **Recomendação:** manter uma forma de contactar
o proprietário para confirmar essas alterações (por ex., SMS ou email) se houver contas de
outras pessoas.

O backup de segurança de uma recuperação por `recover.sh` já é feito com as
escritas bloqueadas. Um bloqueio deixado por uma falha anterior só é retirado quando o
restauro termina com sucesso ou prova que nada foi alterado ou que o estado anterior foi reposto. Um script morto (tempo limite ou sinal)
mantém o bloqueio. Com o bloqueio ativo, o backup **agendado** é ignorado.

Depois de um restauro bem-sucedido ficam guardadas a base anterior (`homeerp_pre_restore_<data>`) e a pasta `.pre-restore-<data>`. **Nenhuma cópia é apagada automaticamente**: ocupam espaço até serem apagadas à mão. Para libertar espaço: `DROP DATABASE homeerp_pre_restore_<data>` e `rm -r .pre-restore-<data>`, por decisão do proprietário.

Os restos de um restauro cortado a meio — a base `homeerp_restore_<data>` que ainda não substituiu a atual e a pasta `.restore-staging-<data>` — são apagados pelo backup ou pelo restauro seguinte, com o bloqueio de operações tomado e só se a base não tiver ligações abertas. Nunca são apagadas as cópias `_pre_restore`, as pastas `.pre-restore-*` nem nomes fora deste formato.

## Instalação / atualização (OnPromise)

Nada disto foi feito pelo desenvolvimento; é o procedimento a seguir quando o proprietário decidir.

**Antes de atualizar:** fazer um backup novo com a versão instalada. Um conjunto `meta=2` criado antes da alteração que põe o `INFO.txt` no `SHA256SUMS` (RV-04) não passa a verificação (`verify-backup.sh`) e não se restaura; os conjuntos antigos não são aceites com aviso. Verificar o backup novo antes de atualizar.

1. Segredos: `./scripts/add-agent-token.sh` (instalação existente) ou `gen-secrets.sh` (nova). Cria o ficheiro **próprio** do serviço, `.env.backup-agent` (`BACKUP_AGENT_ENV_FILE`), só com `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` e `BACKUP_AGENT_TOKEN`; o `.env` da API recebe o mesmo token. O serviço **nunca** vê `SESSION_SECRET` nem `DATABASE_URL`. Com Infisical: sub-pasta `/home-erp/backup-agent` e o modelo `home-erp-backup-agent.env.tmpl` (ver `deploy/infisical/README.md`).
2. Criar o diretório de destino e dar-lhe ao uid 1000: `mkdir -p /srv/backups/home-erp && chown 1000:1000 /srv/backups/home-erp` (ou definir `BACKUP_HOST_DIR`). **Idealmente outro disco/máquina montado**; um destino no mesmo disco não protege de uma falha do disco.
3. Imagens: `backup-agent-<versão>` (publicada pelo workflow Release, ver [06](06-instalacao-producao.md); ou `-f compose.build.yaml`). `HOME_ERP_VERSION=<versão a instalar> docker compose -f compose.prod.yaml up -d`. A variável é obrigatória: sem ela o Compose recusa-se a arrancar (BKP-014).
4. Aceder a Configurações → Backup e restauração; confirmar «Destino utilizável»; **Backup agora**; **Verificar**; **Ensaiar restauro**.
5. Definir agendamento e retenção.

## Arranque recusado

Ainda não publicado (secção «Não lançado» do [CHANGELOG](../../CHANGELOG.md)). Corrige
o caso em que uma instalação que já tinha dados perdia a base (BKP-010, decisão D6):
antes, o arranque criava a base vazia e quem se registasse primeiro ficava
administrador.

Como decide (`apps/api/src/platform/cli/preflight.ts` e `apps/api/src/platform/instance/installation.ts`):

- o **preflight** corre no contentor **antes** de `prisma migrate deploy` (`deploy/api-entrypoint.sh`) e só lê;
- a **prova de instalação anterior** é o ficheiro `.home-erp-installation` no volume de ficheiros (`STORAGE_DIR`), escrito quando a instalação tem o primeiro utilizador. Qualquer outro conteúdo nesse volume também conta como prova, exceto `lost+found`;
- a base é classificada como `missing` (falta), `blank` (sem tabelas), `no-users` ou `has-users`;
- com prova de instalação anterior e base em falta, vazia ou sem utilizadores, a API **recusa-se a arrancar**, e nada é criado nem migrado. Se o volume não puder ser lido, também recusa: em dúvida nunca é «instalação nova»;
- sem prova, é uma instalação nova: arranca e grava a marca.

Se a base for esvaziada **com a API a correr**, o registo fica fechado, também com
convite. Os testes deste comportamento estão em `scripts/test-boot-guard.mjs`
(não reexecutados nesta revisão).

**Efeito na recuperação:** uma base perdida já não se repõe por um arranque
vazio. Ver a secção seguinte, que descreve o que está por confirmar.

## Recuperação sem a API (nem o serviço)

Se a API não arranca ou o serviço está parado, a partir do anfitrião, com o Postgres a correr:

```bash
cd deploy
ENV_FILE=… BACKUP_AGENT_ENV_FILE=… ./scripts/recover.sh default home-erp-AAAAMMDDTHHMMSSZ
# pede «RESTAURAR <nome>»; corre um contentor descartável com a imagem do backup-agent
```

Por baixo, `recover.sh` chama `restore-full.sh` dentro do contentor do backup-agent. Este encadeia verificação, ensaio isolado, backup de segurança e restauro com bloqueio, e para no primeiro erro. `restore-full.sh` é um script do anfitrião dentro da imagem; não é um quinto script do serviço: o serviço continua a executar só os quatro de `SCRIPTS`.

Faz: verificar → ensaio isolado → backup de segurança → restauro com bloqueio (`--maintenance`). Só precisa de Docker. Se o próprio PostgreSQL estiver perdido: subir só o `postgres` com um volume novo e correr o `recover.sh`; o dump traz `_prisma_migrations`. **Por confirmar:** com a marca de instalação no volume de ficheiros, o arranque da API recusa uma base vazia, por isso as migrations **não** podem ser aplicadas pela API nesse caso. O procedimento para as aplicar à mão antes do restauro não foi ensaiado nesta revisão. Até ser ensaiado, a recuperação de uma base perdida depende de decisão e validação do proprietário.

Se o serviço morreu a meio de um restauro: o ecrã mostra «Requer atenção» e as escritas ficam bloqueadas. Repetir o restauro (do mesmo backup ou do `prerestore`) com `recover.sh` pode concluir a recuperação. Se o script parar com instruções, o bloqueio mantém-se e a decisão é do administrador, no servidor. **Não há desbloqueio pelo browser.**

## Testes

| O quê                                                                                                                   | Onde                                       | Resultado (data entre parênteses)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitários do serviço (destinos, nomes, retenção, agendamento, sanitização, concorrência, fases do restauro, HTTP/token) | `apps/backup-agent`                        | 70 passam (22/11/2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Unitários da API (admin da instância, proxy, manutenção, palavra-passe)                                                 | `apps/api/src/platform/backup`             | 17 passam (22/11/2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Compatibilidade (puro)                                                                                                  | `apps/backup-agent/src/compat.spec.ts`     | 11 passam (22/11/2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Integração em Docker isolado (`home-erp-test*`, dados fictícios)                                                        | `node scripts/test-backup-restore.mjs`     | 161 verificações (26/11/2026; antes 136, em 22/11) (inclui a secção 13: compatível, antigo, versão mais recente, esquema mais recente/antigo, metadados adulterados, `recover.sh` com reconhecimentos) e o isolamento dos segredos do agente: autorização; backup, verificação, ensaio; caminhos inválidos; concorrência (409 e `flock`); retenção; 4 tipos de corrupção; restauro com manutenção observada (503); rollback após troca; interrupção (`kill -9`) a meio de um backup; agendamento sem browser; `recover.sh` com API e serviço parados |
| Backup de um só instante, em Docker descartável                                                                         | `node scripts/test-backup-consistency.mjs` | corre o `backup.sh` real em modo direto com escritas e importações injetadas depois do _dump_ e do arquivo, e em contínuo; originais alterados e em falta; backup de segurança incompleto; cada backup com êxito é ensaiado                                                                                                                                                                                                                                                                                                                          |

Defeitos encontrados e corrigidos por estes testes: rollback dos ficheiros falhava (lista apagada cedo demais); o estado de manutenção devolvia 503 (prefixo do caminho); o pool do Prisma não era refeito depois do restauro; colisão de nome em dois backups no mesmo segundo; `$VAR»` mal interpretado no bash.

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
- O restauro mantém a base e os ficheiros anteriores até serem apagados à mão: duplica o espaço ocupado.
- O registo da aplicação continua **aberto por omissão**; o administrador da instância pode fechá-lo (Configurações → Utilizadores). Um restauro **fecha** o registo (D12).
- **Não há desbloqueio pelo browser**: com o bloqueio ativo, a recuperação faz-se
  no servidor, com `recover.sh`.
- Se a base de destino já não existir, o restauro prossegue sem acessos atuais
  para reconciliar (regras da D12); essa recuperação foi ensaiada.
