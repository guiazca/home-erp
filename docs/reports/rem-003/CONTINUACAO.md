# REM-003 — Valores, datas e validações (R2.9): ponto de retoma

**Estado (29/11/2026): ENCERRADA.** Os nove defeitos estão integrados na `main`
(#61 `d9d2885`, #62 `a5981a8`, #63 `250f63b`), **sem release nem deployment**.
O processo ficou registado como **não conforme**. Tudo está no
[relatório](relatorio.md).

**Nome:** «REM-003» é o nome que o proprietário deu a esta ronda. No
[plano](../../plans/15-plano-de-remediacao-1.0.0.md), o R2.9 pertence à frente
REM-002; os pacotes R3.x **não** foram iniciados.

**Autorizações:** a de integrar valeu para os #61 a #64 e **termina com esta
ronda**. Não se herda.

## O que fica

- Reauditoria dos nove identificadores e dos TST-002, TST-004 e TST-005, e a
  auditoria incremental da onda (Standard, secção 11): **não feitas**.
- Compatibilidade com datas históricas depois de 2999 (BL-REM003-01) e os
  restantes [achados secundários](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-003).
- R2.1: M21, M24 e M43 (TST-006 continua aberto).
- Os lotes **RL-1, RL-4 e RL-5** da rotina só voltam à lista por um PR próprio.
- A branch `docs/rot-rl-2-report-docs` da rotina espera PR, revisão e a tua
  decisão; não é desta ronda.

## Recursos

Contentores, servidores e processos das duas sessões removidos e a remoção
verificada. `home-erp-postgres` não foi usado. Cópias e guiões ficaram só na
pasta temporária da sessão.
