# Central de e-mails (API)

**Chave:** `mail` · **Issue de origem:** [#4](https://github.com/guiazca/home-erp/issues/4) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** primeiro incremento. Existem a política de acesso (`domain/mail-access.ts`), o modelo `MailAccount` no esquema `mail` (migration `20261224100000_mail_accounts`), a classificação pura de metadados (`domain/mail-classification.ts`: subscrições por `List-Unsubscribe`, mensagens antigas, anexos volumosos, agrupamento por remetente; limiares vêm do chamador), o planeamento de limpeza em lote (`domain/mail-cleanup.ts`: pré-visualização com contagem, tamanho e contas afetadas; sempre para a lixeira e com confirmação; sem chamadas ao fornecedor) e o ranking de remetentes por volume e tamanho (`domain/mail-sender-ranking.ts`, ordem estável, remetentes normalizados) e o mapeamento puro de um recurso de mensagem Gmail em formato de metadados (`domain/gmail-metadata-mapper.ts`: cabeçalhos, tamanho, anexos por tamanho de partes com nome; sem corpo; erros de formato explícitos). Limitação: com o âmbito `gmail.metadata` o Gmail não devolve os tamanhos das partes, pelo que `hasAttachments` e `attachmentBytes` só ficam preenchidos quando o recurso as traz; a deteção de anexos volumosos exige decisão sobre o âmbito. Acrescentados, sem rotas nem ligação a serviços: cifragem de tokens (`domain/token-cipher.ts`, AES-256-GCM), PKCE, `state` e regras do OAuth Gmail só de metadados (`domain/gmail-oauth.ts`), com cliente HTTP injetado e testes com fornecedor simulado. Rotas de contas em `/api/v1/mail/accounts` (listar, registar, alterar a flag `owner_visible` e desligar), com persistência Prisma (`infrastructure/prisma-mail-accounts.repository.ts`), textos em `packages/i18n/locales/pt-PT/errors-mail.json` e teste de integração HTTP com base `_it` descartável. Escolha segura do alvo de cancelamento de subscrições (`domain/unsubscribe-target.ts`: lê o `List-Unsubscribe`, prefere https seguro sobre mailto, recusa http, esquemas desconhecidos, hosts locais/privados, IP literal, credenciais na URL e URLs longas; nunca segue links nem envia mensagens; a execução fica para um passo confirmado pelo utilizador). Ainda sem ligação OAuth: o registo não guarda tokens, pelo que nenhuma mensagem é lida. Sem credenciais reais. Sem registo de auditoria da flag ainda (ADR-0055 exige-o; fica por fazer). Sem interface. Regra de acesso: o titular gere sempre; o OWNER lê e gere só com `ownerVisible` (decisão do proprietário, 24/12/2026). Decisões em [ADR-0055](../../../../../docs/decisions/ADR-0055-central-de-emails-multi-conta-oauth.md) (aceite pelo proprietário a 24/12/2026).

**Objetivo:** ligar várias contas de e-mail ao mesmo agregado, cada uma com autorização própria do titular, e ajudar a limpar e organizar a caixa.

**Desenvolvimento:** implementar conectores Gmail/Outlook, OAuth, gestão e armazenamento seguro de credenciais, com mocks e dados sintéticos, dentro da tarefa atribuída. A ligação a contas reais e a leitura, movimentação ou eliminação de e-mails reais exigem autorização e consentimento aplicáveis. Ninguém lê a caixa de outra pessoa sem consentimento dela.

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/mail/...`; tabelas no esquema PostgreSQL `mail`; modelos em `apps/api/prisma/mail.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`, e tarefas em segundo plano em `jobs/` (**a criar**; ainda não existem). As tarefas, quando existirem, nunca correm dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/mail/` (**a criar**).
- Textos em `packages/i18n/locales/pt-PT/mail.json` e `errors-mail.json` (**a criar**).
- Interface em `apps/web/src/modules/mail/` (**a criar**; hoje só existe o README).
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.
