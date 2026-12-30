# Central de e-mails (API)

**Chave:** `mail` · **Issue de origem:** [#4](https://github.com/guiazca/home-erp/issues/4) (fechada; texto em [backlog de ideias](../../../../../docs/plans/23-ideias-backlog.md))
**Estado:** completo para Gmail e testado só com um fornecedor simulado; nenhuma conta real foi ligada. Outlook não tem adaptador. Decisões em [ADR-0055](../../../../../docs/decisions/ADR-0055-central-de-emails-multi-conta-oauth.md); instalação em [«Ligar o Gmail»](../../../../../docs/operations/06-instalacao-producao.md#ligar-o-gmail).

- **Acesso** (`domain/mail-access.ts`): o titular gere sempre; o OWNER lê e gere só com `ownerVisible` ou quando o titular está arquivado. Só o titular autoriza a conta e muda a flag. Uma conta que não se pode ler responde 404.
- **Ligação** (`application/gmail-connection.service.ts`, `domain/gmail-oauth.ts`): código com PKCE, âmbito `gmail.modify`, `state` de uso único por dez minutos. Os tokens ficam cifrados com `MAIL_TOKEN_KEY` (AES-256-GCM). O regresso da Google redireciona para `/correio?gmail=<resultado>`. Desligar revoga o acesso e apaga tokens e metadados.
- **Leitura** (`jobs/mail-sync.scheduler.ts`, `application/mail-sync.ts`): tarefa `mail.sync` na fila da plataforma, logo após a ligação, de seis em seis horas ou a pedido. Lista os identificadores, lê só as mensagens novas, esquece as que saíram e guarda à medida que lê. O limite da Google adia a tarefa um minuto. O motivo de uma paragem fica na conta: `RECONNECT`, `REFUSED` ou `TEMPORARY`.
- **Dados guardados:** remetente, assunto (200 caracteres), data, tamanhos, `List-Unsubscribe` e se aceita o cancelamento num clique. Nunca corpos nem anexos. O texto de uma mensagem é lido a pedido e não é guardado.
- **Limpeza** (`domain/mail-cleanup.ts`, `domain/mail-trash.ts`): pré-visualização e confirmação com a mesma contagem e tamanho; só `messages.trash`, até 200 mensagens por confirmação, das mais antigas para as mais recentes. A auditoria guarda só a contagem.
- **Cancelar subscrições** (`domain/unsubscribe-target.ts`, `domain/mail-unsubscribe.ts`): por esta ordem, sempre com confirmação e com o método dito no ecrã:
  1. **um clique**, com `List-Unsubscribe` por HTTPS e `List-Unsubscribe-Post` (RFC 8058): POST, sem seguir redirecionamentos e só para endereços públicos;
  2. **e-mail**, com `mailto:` no `List-Unsubscribe`: uma mensagem da caixa do titular (`messages.send`, `domain/plain-text-message.ts`) para o único endereço indicado, com o assunto e o texto à vista. `cc`, `bcc` e outros campos são ignorados;
  3. **página do remetente**: o ecrã mostra a ligação para a pessoa abrir.

  Os pedidos 1 e 2 estão desligados sem `MAIL_UNSUBSCRIBE_ENABLED=true`.

- **Bloquear um remetente** (`application/mail-blocked-senders.service.ts`, `GET`, `POST` e `DELETE .../blocked-senders`): a leitura em segundo plano move para o lixo as mensagens recebidas depois do bloqueio, e a conta passa a ser lida de 15 em 15 minutos. Não cria filtros no Gmail (isso exigiria outra autorização, `gmail.settings.basic`), por isso só atua com a API a correr. Os bloqueios acabam ao desligar a conta.
- **Auditoria:** autorizar, desligar, mudar a partilha e ler o texto de uma mensagem ficam registados, sem conteúdo.
- Os limiares de «antiga» (365 dias) e «anexo grande» (10 MB) são omissões de produto, que o cliente pode enviar.

**Objetivo:** ligar várias contas de e-mail ao mesmo agregado, cada uma com autorização própria do titular, e ajudar a limpar e organizar a caixa.

**Desenvolvimento:** só com mocks e dados sintéticos. A ligação a contas reais e a leitura ou movimentação de e-mails reais exigem autorização do proprietário e consentimento do titular. Ninguém lê a caixa de outra pessoa sem consentimento dela.

**Regras da estrutura** ([ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md)):

- Rotas em `/api/v1/mail/...`; tabelas no esquema PostgreSQL `mail`; modelos em `apps/api/prisma/mail.prisma`.
- Entrada pública em `index.ts` e manifesto em `manifest.ts`, e tarefas em segundo plano em `jobs/`. As tarefas nunca correm dentro de um pedido HTTP.
- Credenciais de serviços externos ficam na plataforma, não nas tabelas desta aplicação.
- Testes de integração em `apps/api/test/integration/mail-*.itest.ts`.
- Textos em `packages/i18n/locales/pt-PT/mail.json` e `errors-mail.json`.
- Interface em `apps/web/src/modules/mail/`.
- Outras aplicações só importam de `index.ts` desta pasta. Esta aplicação não importa o interior de nenhuma outra.
- Toda a tabela privada tem `household_id`; teste negativo de isolamento obrigatório.

**Comandos:** `pnpm --filter @home-erp/api test`, `pnpm --filter @home-erp/api typecheck`, `pnpm --filter @home-erp/api lint`.

**Ficheiros partilhados (uma linha, no fim):** `apps/api/src/app.module.ts`, `packages/i18n/src/index.ts`, `apps/api/prisma/*.prisma`, `apps/api/prisma/core.prisma`.

**Leitura sob demanda (29/12/2026):** `GET /api/v1/mail/accounts/:id/messages/:messageId/text` lê o texto de uma mensagem guardada da conta, no momento do pedido, e não guarda nada (`domain/gmail-message-text.ts`, `readMessageText`). Regra em [ADR-0055, emenda de 29/12/2026](../../../../../docs/decisions/ADR-0055-central-de-emails-multi-conta-oauth.md). Apagar uma mensagem de cada vez usa `cleanup?ids=...` com a mesma confirmação de contagem e tamanho.
