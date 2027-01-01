# Tarefas da família (API)

**Chave:** `family-tasks` · **Decisão:** [ADR-0065](../../../../../docs/decisions/ADR-0065-tarefas-da-familia-por-ia.md)

Uma lista por agregado, com dois estados (`PLANNED`, `DONE`). A IA lista, cria e muda o estado com uma
credencial própria; corrigir e apagar é só para pessoas.

- Rotas em `/api/v1/family-tasks`; tabelas no esquema `family_tasks`; modelos em `apps/api/prisma/family-tasks.prisma`.
- A unicidade de uma tarefa planeada é um índice parcial, escrito à mão na migração: o Prisma não o mostra no esquema.
- Ferramentas da IA em `apps/mcp-server/src/family-task-tools.ts`. Textos em `family-tasks.json` e `errors-family-tasks.json`.
- Testes de integração em `apps/api/test/integration/family-tasks/`.
