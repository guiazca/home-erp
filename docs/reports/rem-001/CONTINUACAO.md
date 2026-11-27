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
| R1.2 (BKP-001, 002, originais da 003) | [#39](https://github.com/guiazca/home-erp/pull/39) **integrado** (`f18a4ff`, CI verde) |
| Volume do ensaio (BKP-019) | [#41](https://github.com/guiazca/home-erp/pull/41): revisão `APPROVE`, QA `PASS`, CI verde; **à espera de aprovação** |
| R1.3 (retenção: BKP-003, 004, 006) | [#43](https://github.com/guiazca/home-erp/pull/43): revisão e QA favoráveis no código final, CI verde; **à espera de aprovação** |
| R1.4 (BKP-007, 008, 010, 011, 015, **018**) | por fazer; **D6 decidida**; começar depois de o #43 e o #41 estarem decididos (mesmos ficheiros) |
| R1.5 (BKP-005, UI-001, UI-005, CON-010, TST-003) | por fazer; BKP-005 pede a **D7** (revisão humana, **pendente**) e **não** se repete a procura de variantes bloqueada na QA-001 |
| R1.9 (CI e release) | [#42](https://github.com/guiazca/home-erp/pull/42): TST-009, 010, 012, 015; revisão e QA favoráveis, CI verde; **à espera de aprovação** (inclui nota na constituição). **TST-011 e 013 esperam pela DE-4** |

Ordem sugerida de integração: #41, #43 (leva a `main` e revalida), #42 (idem; o
catálogo regenera-se).

## Notas para o R1.4

- **Começar pela BKP-018:** não partilha ficheiros com o #41 nem com o #43, pode
  deixar o ERP em baixo depois de um restauro e torna a suíte intermitente.
- **BKP-018:** a religação em
  [maintenance.module.ts](../../../apps/api/src/maintenance/maintenance.module.ts)
  concorre com o `/health/ready`, que o middleware deixa passar. Reprodução:
  ativar e remover a *flag* de manutenção, cortar as ligações e carregar o
  `/health/ready` **de dentro do contentor da API** (porta 3333). Precisa de teste
  de regressão que falhe antes.
- A suite de backup pode falhar no §14 por esta corrida. **Não repetir até passar
  sem o dizer.**
- **BKP-015:** há um caminho plausível, lido pela QA do #43 (restauro pelo ecrã
  durante o ensaio do `recover.sh` pode retirar o bloqueio da recuperação). **Não
  está ensaiado:** o comando da QA que o ia fazer foi travado por uma verificação
  de segurança da ferramenta; não se repete nem se contorna sem o proprietário.
- **Sinais numa recuperação pelo anfitrião** (QA do #43, igual na base):
  `SIGINT` é ignorado; `docker stop -t 15` é ignorado e o restauro conclui; um
  `docker stop` simples mata o contentor ao fim de cerca de 1 s, **sem rollback** e
  com o bloqueio de escritas mantido. Só `docker kill --signal=TERM` provou o
  rollback. Relaciona-se com a BKP-007.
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
- Até o #41 estar integrado, cada `restore-isolated.sh` em modo do anfitrião deixa
  um volume anónimo: conferir `docker volume ls`.
- Antes de qualquer ambiente, o
  [procedimento seguro](../../../skills/home-erp-testing/references/ambientes.md).
