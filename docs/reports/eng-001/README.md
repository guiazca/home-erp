# ENG-001 — Governação de engenharia e preparação da remediação

**Data:** 27/11/2026. **Estado:** entregue para aprovação. Nenhum merge, release,
deployment ou acesso à produção. A fase geral de correções **não começou**.

## Para ler, por esta ordem

1. [Decisões pendentes](decisoes-pendentes.md)
2. [Riscos e limitações](riscos-e-limitacoes.md)
3. [Engineering Standard](../../engineering/01-engineering-standard.md) (proposto)
4. [Plano de remediação](../../plans/15-plano-de-remediacao-1.0.0.md) (proposto)
5. [Reserva de áreas](reserva-de-areas-proposta.md) (D16, proposta)
6. [Critérios da QA-002](qa-002-criterios.md) (proposta)
7. [Rotina diária e permissões](../../operations/04-rotina-diaria.md)

## Pull requests, pela ordem de integração proposta

| Ordem | PR | Conteúdo |
| --- | --- | --- |
| 1 | [#35](https://github.com/guiazca/home-erp/pull/35) | TST-001, um ficheiro de teste |
| 2 | [#36](https://github.com/guiazca/home-erp/pull/36) | SEC-001: `body-parser` e nginx, sem persistência |
| 3 | [#37](https://github.com/guiazca/home-erp/pull/37) | Documentação QA-001 |
| 4 | [#38](https://github.com/guiazca/home-erp/pull/38) | Esta pasta, o Standard, o plano, a rotina, `AGENTS.md` e registo diário |

O CI, a validação e as revisões do #35 e do #36 estão nos próprios PR.

## Estado das permissões da rotina diária

| Permissão | Antes | Agora | Restrição efetiva? |
| --- | --- | --- | --- |
| Merge e commits na `main` | autorizado | proibido | **Não:** só *prompt* (R-04) |
| Google Drive, Google Docs, Claude Docs, Shopify | associados | **retirados** | **Sim**, segundo a API; confirmar na 1.ª execução |
| Claude Code Remote | associado | associado | — (P0-3) |
| `Bash`, `Read`, `Write`, `Edit`, `Glob`, `Grep` | sim | sim | necessárias |
| `WebSearch`, `WebFetch` | sim | sim | — (P0-3) |
| Push de branches | sim | `*/rot-*` | só *prompt* quanto ao nome |
| Horário (03:00, Lisboa), modelo e ambiente | — | **inalterados** | — |
