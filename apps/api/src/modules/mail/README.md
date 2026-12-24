# Central de e-mails (API)

**Chave:** `mail` · **Issue de origem:** [#4](https://github.com/guiazca/home-erp/issues/4) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** só esta pasta. Sem código, rotas, tabelas ou textos.

**Objetivo:** ligar várias contas de e-mail ao mesmo agregado, cada uma com autorização própria do titular, e ajudar a limpar e organizar a caixa.

**Desenvolvimento:** implementar conectores Gmail/Outlook, OAuth, gestão e armazenamento seguro de credenciais, com mocks e dados sintéticos, dentro da tarefa atribuída. A ligação a contas reais e a leitura, movimentação ou eliminação de e-mails reais exigem autorização e consentimento aplicáveis. Ninguém lê a caixa de outra pessoa sem consentimento dela.

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/mail/...`; tabelas no esquema PostgreSQL `mail`; modelos em `apps/api/prisma/mail.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`. Tarefas em segundo plano em `jobs/`, nunca dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/mail/`.
- Textos em `packages/i18n/locales/pt-PT/mail.json` e `errors-mail.json`.
- Interface em `apps/web/src/modules/mail/`.
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.
