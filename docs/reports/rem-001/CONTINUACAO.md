# REM-001 — Ponto de retoma

**Atualizado:** 27/11/2026. Basta para continuar sem a conversa anterior. O
detalhe de cada trabalho está no respetivo PR; o estado de cada defeito no
[catálogo](../qa/catalogo-de-defeitos.md#estado-da-remediação).

## Autorização em vigor (proprietário, 27/11/2026)

Pacotes **R1.2, R1.3, R1.4, R1.5 e R1.9** do
[plano](../../plans/15-plano-de-remediacao-1.0.0.md), com prioridade a backups,
restauro e P0. Para cada um: confirmar a causa, teste a falhar, correção, cenários
reais, revisão independente, CI, catálogo e PR. **Nenhum PR de remediação se
integra sem aprovação.** Sem produção, releases, deployment ou funcionalidades.
Dados só sintéticos; **não tocar em `home-erp-postgres` nem no seu volume**.
R2.1 e R1.6 a R1.8: **não confirmados**. Avaliação da data a **15/12**.

## Estado

| Pacote | Estado |
| --- | --- |
| R1.2, R1.3 e volume do ensaio (BKP-001 a 004, 006, 019) | [#39](https://github.com/guiazca/home-erp/pull/39), [#41](https://github.com/guiazca/home-erp/pull/41) e [#43](https://github.com/guiazca/home-erp/pull/43) **integrados** |
| R1.9 (TST-009, 010, 012, 015) | [#42](https://github.com/guiazca/home-erp/pull/42) **integrado** (`4452457`) |
| R1.9, segunda parte (TST-011; DE-4 aprovada) | [#44](https://github.com/guiazca/home-erp/pull/44) **integrado** (`c64f16d`). A TST-013 continua aberta; a release nova **nunca foi executada** |
| R1.4, primeiro PR (**BKP-018**, P1) | [#45](https://github.com/guiazca/home-erp/pull/45) **integrado** (`c3edc32`) |
| R1.4, segundo PR (*scripts* de restauro: BKP-007 e parte da 010 e 011) | [#46](https://github.com/guiazca/home-erp/pull/46) **integrado** |
| R1.4, terceiro PR (arranque, BKP-010, **D6**, DE-3) | [#47](https://github.com/guiazca/home-erp/pull/47); [ADR-0026](../../decisions/ADR-0026-lost-database-startup.md) **Aceite** (28/11) |
| R1.4, o que falta | bloqueio de escritas (BKP-008); BKP-011 (resto); BKP-015 (suspeita) |
| R1.5 | **BKP-005** corrigida na mitigação para a 0.3.0, com a [D7 resolvida](d7-bkp005.md); CON-010 e TST-003 integrados; UI-001 e UI-005 no [#51](https://github.com/guiazca/home-erp/pull/51), por integrar |

## Notas para o resto do R1.4

- **BKP-015:** há um caminho plausível, lido pela QA do #43 (restauro pelo ecrã
  durante o ensaio do `recover.sh` pode retirar o bloqueio da recuperação). **Não
  está ensaiado:** o comando da QA que o ia fazer foi travado por uma verificação
  de segurança da ferramenta; não se repete nem se contorna sem o proprietário.
- **Sinais numa recuperação pelo anfitrião** (QA do #43, igual na base):
  `SIGINT` é ignorado; `docker stop -t 15` é ignorado e o restauro conclui; um
  `docker stop` simples mata o contentor ao fim de cerca de 1 s, **sem rollback** e
  com o bloqueio de escritas mantido. Só `docker kill --signal=TERM` provou o
  rollback. Relaciona-se com a BKP-007.
- **Recusa de um restauro (#46):** o ecrã mostra uma mensagem genérica; as
  instruções estão no registo da operação. Nenhum teste atravessa o agente com a
  saída 3 de ponta a ponta (há o teste unitário do agente). Com o PostgreSQL sem
  responder **depois da verificação inicial** e antes de qualquer alteração, a
  saída continua a ser 1 e o bloqueio que este restauro criou sai. Com o bloqueio ativo a web mostra só
  «Em manutenção» (e «Nada é perdido»), mesmo com a operação em «Requer
  atenção»; é código da `main`, por decidir.
- **Backup de uma base sem utilizadores** (revisão do #47, já assim na `main`): um
  backup agendado com êxito sobre ela conta para a retenção e pode empurrar os
  conjuntos bons. O documento 09 manda parar o serviço; uma proteção no código
  fica por decidir.
- **Compatibilidade com o destino sem tabelas** (já assim na `main`): comparar com
  as migrations que vêm na imagem evitaria depender do passo manual.
- **BKP-008:** a geração periódica de cobranças
  ([charge-top-up.ts](../../../apps/api/src/recurring/charge-top-up.ts)) escreve
  na base **sem olhar para a manutenção**: ver se escreve durante um restauro.
- Os testes da porta da release só conhecem os *jobs* atuais: um *job* novo de
  publicação sem `needs` passaria.
- No ensaio, um erro de leitura de uma cópia temporária extraída ainda retira a
  marca (`check_files_sha`).
- `scripts/test-restore-cleanup.mjs`: um erro transitório do Docker no vigia
  rebenta o teste **sem limpar** (aconteceu a 27/11, com um 500 do Docker Desktop).
- D6: ver o [texto da decisão](../eng-001/decisoes-pendentes.md). O teste «sem
  estado anterior, os restantes ficam por rever» passou **vazio** quando a base
  não foi recuperada (a API arrancou sobre uma base vazia): endurecer.
- Agendamento: segundo a QA (por leitura), um backup agendado que falhe **não é
  repetido nesse horário**.

## Ambientes

- `node scripts/test-backup-consistency.mjs`: autónomo; limpa e verifica.
- Suite de backup: *stack* com `-f deploy/compose.prod.yaml` **sempre** (o
  `compose.yaml` da raiz aponta ao ambiente de desenvolvimento e o `-p` não o
  isola), `COMPOSE_PROJECT_NAME=home-erp-test<sufixo>` **e** o mesmo valor em `-p`
  (`lib.sh` e `recover.sh` só leem a variável; por omissão `home-erp`), `ENV_FILE`
  e `BACKUP_AGENT_ENV_FILE` próprios, endereço da própria *stack* passado ao teste,
  `BACKUP_HOST_DIR` novo; porta só em *loopback*; `down -v` com os mesmos `-p` e
  `-f`. A suite precisa de uma *stack* **nova**.
- Antes de qualquer ambiente, o
  [procedimento seguro](../../../skills/home-erp-testing/references/ambientes.md).
