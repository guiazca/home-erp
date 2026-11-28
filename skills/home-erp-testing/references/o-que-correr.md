# O que cada verificação prova

**Antes de correr** algo que use uma base, uma API, um contentor ou uma *stack*:
[procedimento seguro](ambientes.md). Os smokes, o e2e e os testes de backup têm
**omissões que apontam ao ambiente de desenvolvimento ou a outra *stack***: ver o
mapa de alvos do passo 1.

| Comando | Prova | **Não** prova | No CI |
| --- | --- | --- | --- |
| `pnpm lint && pnpm typecheck && pnpm test` | Regras de fronteira, tipos, unitários (com Prisma simulado) | Nada contra PostgreSQL | quando há código |
| `pnpm release:check && pnpm test:release` | Versões, nginx **como texto**, workflows, *skills* | Comportamento do proxy | sempre |
| `pnpm secret-scan` (**depois** de `git add`) | Padrões conhecidos de segredos | Todas as formas (TST-012) | sempre |
| `pnpm --filter @home-erp/api test:integration` | Concorrência e regras em PostgreSQL real, com dados sintéticos, numa base `*_it` | Rotas HTTP completas | quando toca na API |
| `pnpm smoke`, `pnpm smoke:isolation` | HTTP ponta a ponta e isolamento | Ecrãs | **nunca** |
| `pnpm test:e2e` | Percursos no ecrã com eventos sintéticos | Cliques e teclado reais | **nunca** |
| `node scripts/test-backup-consistency.mjs` | Que um backup «com êxito» restaura, com escritas e importações injetadas | A API real; o modo do anfitrião | **nunca** |
| `node scripts/test-restore-recovery.mjs` | Que um restauro cortado ou sem PostgreSQL não anuncia o que não sabe nem apaga cópias ou ficheiros | A API, o agente e a interface; cortes durante o `pg_restore` | **nunca** |
| `node scripts/test-boot-guard.mjs` | Que uma instalação que perdeu a base não arranca vazia nem aberta | A `compose` completa, o nginx e a recuperação pelo anfitrião | **nunca** |
| `node scripts/test-backup-restore.mjs` | Backup e restauro numa *stack* isolada | `amd64` real, todas as interrupções | **nunca** |
| `node scripts/test-upgrade.mjs` | Atualização e rollback | Idem | **nunca** |

Um conjunto verde coexistiu com 126 defeitos. Para cada regra crítica, confirmar
que **algum teste falha** quando ela se parte.
