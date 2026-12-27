# Central de e-mails (interface)

**Chave:** `mail`. Rota `/correio`, entrada de menu e título de página registados em `apps/web/src/platform/modules/navigation.ts` e `apps/web/src/App.tsx`.

**Estado real:** ecrã de contas ligadas (`MailAccountsPage.tsx`) com resumo por conta (contagens e remetentes com subscrição), só leitura, a partir de `GET /mail/accounts` e `GET /mail/accounts/:id/summary`. Não há ligação a Gmail nem botões de escrita. Textos em `packages/i18n/locales/pt-PT/mail.json`.

**Planeado, ainda não existe:** ligação e desligação de contas pela interface, pesquisa de mensagens, limpeza em lote com pré-visualização, cancelamento de subscrições e testes E2E em `apps/web/e2e/mail/`. O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/mail/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
