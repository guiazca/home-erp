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
| R1.2 (BKP-001, 002, originais da 003) | [#39](https://github.com/guiazca/home-erp/pull/39): revisto e com QA; **à espera de aprovação** |
| R1.3 (retenção: BKP-003, 004, 006) | por fazer; assenta no #39 (`backup.sh`) |
| R1.4 (BKP-007, 008, 010, 011, 015) | por fazer; o arranque da API espera pela **D6** |
| R1.5 (BKP-005, UI-001, UI-005, CON-010, TST-003) | por fazer; BKP-005 pede a **D7** (revisão humana) e **não** se repete a procura de variantes bloqueada na QA-001 |
| R1.9 (CI e release) | por fazer. A TST-009 foi **observada** a 27/11: o CI do *push* do #36 foi cancelado pelo *push* seguinte; validou-se a `main` com uma execução manual |

## Notas para o R1.3

- Há **duas** implementações da retenção: `backup.sh --prune` (a que apaga) e
  `planRetention` em `apps/backup-agent/src/backups.ts` (a que o ecrã mostra).
- `main.ts` consome uma hora agendada perdida por ciclo (BKP-004): extrair uma
  função pura em `schedule.ts` e testá-la com relógio falso.
- «Comprovadamente restaurável» não tem hoje registo no conjunto: o ensaio não
  deixa marca. Relaciona-se com a DE-1.

## Ambientes

- `node scripts/test-backup-consistency.mjs`: autónomo; limpa e verifica.
- Suite de backup: *stack* com `-f deploy/compose.prod.yaml` **sempre** (o
  `compose.yaml` da raiz aponta ao ambiente de desenvolvimento e o `-p` não o
  isola), `COMPOSE_PROJECT_NAME=home-erp-test<sufixo>` **e** o mesmo valor em `-p`
  (`lib.sh` e `recover.sh` só leem a variável; por omissão `home-erp`), `ENV_FILE`
  e `BACKUP_AGENT_ENV_FILE` próprios, endereço da própria *stack* passado ao teste,
  `BACKUP_HOST_DIR` novo; porta só em *loopback*; `down -v` com os mesmos `-p` e
  `-f`.
- **Cada `restore-isolated.sh` em modo do anfitrião deixa um volume anónimo** com
  a base restaurada (achado novo, ver o #39; correção **por autorizar**): conferir
  `docker volume ls`.
- Agendamento: segundo a QA (por leitura), um backup agendado que falhe **não é
  repetido nesse horário**. A ter em conta no R1.3.
- Antes de qualquer ambiente, o
  [procedimento seguro](../../../skills/home-erp-testing/references/ambientes.md).
