# REM-003 — Valores, datas e validações (R2.9): ponto de retoma

**Estado (28/11/2026): trabalho concluído até ao limite da autorização.** Os nove
defeitos estão corrigidos em branch e validados. **Falta a aprovação do
proprietário para integrar.** Tudo o resto está no [relatório](relatorio.md).

**Nome:** «REM-003» é o nome que o proprietário deu a esta ronda. No
[plano](../../plans/15-plano-de-remediacao-1.0.0.md), o R2.9 pertence à frente
REM-002; os pacotes R3.x **não** foram iniciados.

## Autorizações (pedido de 28/11/2026)

Implementar, commits nas branches de trabalho, push e abrir PR. **Integrar
depende de nova aprovação.** Excluídos: importações, #51, produção, dados reais,
releases, deployment, funcionalidades novas e FIN-011.

## Decisões (28/11/2026)

- **D8 aprovada** (texto no pedido): recusar casas abaixo da unidade mínima em
  movimentos, faturas e recorrências; pelo menos 6 casas em taxas e preços
  unitários; notação portuguesa; nunca arredondar em silêncio; não reescrever
  valores históricos.
- `firstStatementMonth` não pode ser anterior ao mês civil da compra.
- Taxas e preços unitários: não mexer (continuam até 12 casas).

## Para retomar

1. Aprovação e integração, pela ordem: **#61** (`ef70106`) → **#62** (`e2ef24c`) e
   **#63** (`f9a6312`) → o PR de documentação (branch `docs/rem-003-state`).
2. Antes de cada *merge*, juntar a `main` na branch e confirmar o CI. No #62, o
   CI do PR salta a integração: disparar `ci.yml --ref`.
3. Depois de integrar: catálogo para «integrado» pelo gerador, `current-state`,
   reauditoria.
4. Os lotes **RL-1, RL-4 e RL-5** da rotina só voltam à lista por um PR próprio,
   depois da integração.
5. Decisões pendentes e achados secundários: [relatório](relatorio.md) e
   [backlog](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-003).

## Recursos

Contentores descartáveis próprios (`home-erp-test-rem003-pg`, `…-qa*`,
`…-review*`, dados em `tmpfs`) **removidos**; servidores locais parados.
Limpeza verificada: sem contentores, volumes, redes, portas nem processos da
sessão. Um Chrome sem interface do implementador tinha ficado órfão (o guião caiu
sem o fechar); foi terminado e o seu perfil descartável removido.
`home-erp-postgres` não foi usado. As cópias e os guiões ficaram só na pasta
temporária da sessão, que um reinício pode apagar.
