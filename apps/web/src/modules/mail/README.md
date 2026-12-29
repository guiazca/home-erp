# Central de e-mails (interface)

**Chave:** `mail`. Rota `/correio`, entrada de menu e título de página registados em `apps/web/src/platform/modules/navigation.ts` e `apps/web/src/App.tsx`.

**Estado:** contas com o seu estado real (`MailAccountsPage.tsx`, `MailAccountRow.tsx`), adicionar conta (`AddMailAccountForm.tsx`), consentimento e ida à Google (`ConnectGmailDialog.tsx`), resumo, pesquisa, mensagens de um remetente, limpeza em lote (`MailBatchCleanup.tsx`, `MailTrashConfirm.tsx`) e cancelamento de subscrições. Quem só lê não vê ações. Sem testes E2E próprios. Regras na [pasta da API](../../../../api/src/modules/mail/README.md). Textos em `packages/i18n/locales/pt-PT/mail.json`.

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
