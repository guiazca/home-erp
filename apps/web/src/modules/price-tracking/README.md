# Seguidor de preços (interface)

**Chave:** `price-tracking`. Só esta pasta. Ecrã em `/acompanhamento-precos`: adicionar por endereço, lista, histórico, preço-alvo, pausar, remover (só o proprietário) e voltar a tentar uma loja que recusou a leitura.

Ecrãs e componentes próprios ficam aqui. Registo no menu em `apps/web/src/platform/modules/navigation.ts` e rota em `apps/web/src/App.tsx`. Testes E2E de ecrã em `apps/web/e2e/screens/seguidor-precos.spec.ts` (estado vazio e leitor); só correm com a base de desenvolvimento reiniciada pelo proprietário. Histórias do Storybook: `*.stories.tsx` nesta pasta (o glob está em `apps/web/.storybook/main.ts`), com dados sintéticos, para o gráfico de preço, o histórico e os alertas. O que duas aplicações usarem passa para `apps/web/src/ui`, com história no Storybook. Regras em [ADR-0052](../../../../../docs/decisions/ADR-0052-estrutura-multi-aplicacoes.md) e na [pasta da API](../../../../api/src/modules/price-tracking/README.md).

**Comandos:** `pnpm --filter @home-erp/web test`, `pnpm --filter @home-erp/web typecheck`, `pnpm --filter @home-erp/web lint`, `pnpm test:e2e`.
