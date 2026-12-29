# Central de e-mails (interface)

**Chave:** `mail`. Rota `/correio`, entrada de menu e título de página registados em `apps/web/src/platform/modules/navigation.ts` e `apps/web/src/App.tsx`.

**Estado real:** ecrã de contas (`MailAccountsPage.tsx`) com resumo por conta, desligação com confirmação; pesquisa de mensagens (`MailMessagesSearch.tsx`); pré-visualização de limpeza (`MailCleanupPreview.tsx`) e pré-visualização do cancelamento de subscrições (`MailUnsubscribePreview.tsx`), com testes unitários por componente. Não há ligação a Gmail pela interface. Textos em `packages/i18n/locales/pt-PT/mail.json`.

**Ainda não existe:** testes E2E em `apps/web/e2e/mail/` (a pasta não existe), e a confirmação de cancelamento de subscrições pela interface está em revisão (PR #788). O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/mail/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
