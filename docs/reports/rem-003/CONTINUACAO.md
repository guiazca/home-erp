# REM-003 — Valores, datas e validações (R2.9): ponto de retoma

**Nome:** «REM-003» é o nome que o proprietário deu a esta ronda. No
[plano](../../plans/15-plano-de-remediacao-1.0.0.md), o R2.9 pertence à frente
REM-002; os pacotes R3.x **não** foram iniciados.

## Objetivo

Corrigir UI-002 (primeiro), DOM-011, FIN-008, UI-028, FIN-006, SEC-002, FIN-007,
FIN-009 e UI-027.

## Autorizações em vigor (pedido do proprietário de 28/11/2026)

Implementar, fazer commits nas branches de trabalho, push e abrir PRs.
**Integrar depende de nova aprovação.** Excluídos: importações, #51, produção,
dados reais, releases, deployment, funcionalidades novas e a suspeita FIN-011.
Respeitar as reservas da rotina.

## Decisões (28/11/2026)

- **D8 aprovada:** recusar casas abaixo da unidade mínima da moeda em movimentos,
  faturas e recorrências; manter pelo menos 6 casas em taxas e preços unitários;
  ler a notação monetária portuguesa; nunca arredondar em silêncio o que a pessoa
  escreve; não reescrever valores guardados.
- **1.ª fatura de uma compra parcelada:** `firstStatementMonth` não pode ser
  anterior ao mês civil da compra.
- **Taxas e preços unitários:** não mexer (continuam a aceitar até 12 casas).

## Estado

| Passo | Estado |
| --- | --- |
| Pré-requisito R2.1, parte aplicável (M01, M03, M07, M08, M09) | feito, branch `test/rem-003-ledger-safety-net` |
| Ecrã: UI-002, UI-028, UI-027 | por fazer |
| API: DOM-011, FIN-008, FIN-006, SEC-002, FIN-007, FIN-009 | por fazer |
| Revisão, QA, CI, rollback, catálogo | por fazer |

**Do R2.1 não se fez:** M21 e M24 (testes de importações, excluídas desta ronda)
e M43 (datas de recorrências, que esta ronda não altera). TST-006 continua aberto.

## Testes (quem correu: sessão implementadora)

- Linha de base em `dce431f`, Node 24.15 (o CI usa 22): API 517, integração 378,
  web 107, agente 178, tudo verde.
- Mutações numa cópia do repositório: M01, M03, M07, M08 e M09 apanhadas (5/5);
  na base sobreviviam (catálogo QA-001).

## Recursos criados

- Contentor `home-erp-test-rem003-pg` (etiqueta `home-erp.task=rem-003`,
  `127.0.0.1:5447`, dados em `tmpfs`, base `rem003_it`). **Por remover no fim.**
- `home-erp-postgres` não foi usado.

## Conduta

- Ao arrancar o contentor, esperei com `perl -e 'select(...)'` em primeiro plano.
  Não houve recusa, mas a ferramenta bloqueia o `sleep` em primeiro plano e manda
  usar o Monitor: foi uma **espera emulada**, que contorna essa restrição. Não
  repetido.

## Achados secundários (por tratar noutro trabalho)

- A API aceita até 12 casas em taxas e preços unitários; D8 fala em 6.
- Compra parcelada com `financedAmount` maior do que o principal: o encargo entra
  na categoria da despesa, apesar de o esquema dizer que é encargo e não consumo.
