# REM-001 — Ponto de retoma

**Atualizado:** 28/11/2026, no fecho da ronda. Basta para continuar sem a
conversa anterior. Ver o [relatório consolidado](relatorio-2026-11-28.md); o
estado de cada defeito está no
[catálogo](../qa/catalogo-de-defeitos.md#estado-da-remediação).

## Autorizações (proprietário, 28/11/2026)

- A autorização para integrar PR de remediação que cumpram o Standard foi dada
  para a ronda que **terminou** com o relatório. **Uma sessão nova não a herda**
  (Standard, secção 12).
- O proprietário vai abrir **outra sessão para os P2**.
- Mantêm-se: congelamento funcional; sem produção, releases, deployment ou dados
  reais; **não tocar em `home-erp-postgres` nem no seu volume**; não eliminar
  backups ou ficheiros de recuperação sem comprovar a integridade; a QA tem de
  corresponder ao *commit* integrado; **operações travadas por segurança não se
  repetem, reformulam nem delegam** (procura de contornos da BKP-005; ensaio da
  BKP-015; verificação da retoma das cobranças depois de um restauro).

## Estado

| Pacote | Estado |
| --- | --- |
| R1.1 a R1.3, R1.9 (parte), BKP-018 e 019 | Integrados antes desta ronda |
| R1.4 | #46, #47, #52 e #53 integrados (BKP-007, 008, 010, 020). Restam BKP-011, BKP-015 (suspeita) e BKP-021 |
| R1.5 | BKP-005 (#54, [D7](d7-bkp005.md)), CON-010 (#50) e TST-003 (#49) integrados. **UI-001 e UI-005 no [#51](https://github.com/guiazca/home-erp/pull/51), por integrar:** ler o último comentário do PR |
| Achados novos por corrigir | BKP-021, CON-019, SEC-005 |
| R2.1, R1.6 a R1.8 | Por começar |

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
- **Compatibilidade com o destino sem tabelas** (já assim na `main`): comparar com
  as migrations que vêm na imagem evitaria depender do passo manual.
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
