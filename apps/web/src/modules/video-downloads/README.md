# Descarregador de vídeos (interface)

**Chave:** `video-downloads`. Ecrã `/videos`, com entrada no menu enquanto a aplicação está ativa.

`VideoDownloadsPage.tsx` pede um endereço e um formato (vídeo até 1080p, até 720p ou só áudio) e mostra os pedidos com estado, progresso, tamanho e motivo de falha; a lista atualiza-se sozinha enquanto algo está em curso. `JobActions.tsx` guarda o ficheiro, cancela, repete e remove. Quem só lê vê a lista e pode guardar ficheiros. Se o servidor tiver os descarregamentos desligados, o ecrã diz isso e não aceita pedidos.

Textos em `packages/i18n/locales/pt-PT/video-downloads.json`. História no Storybook. Sem testes E2E. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/video-downloads/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`.
