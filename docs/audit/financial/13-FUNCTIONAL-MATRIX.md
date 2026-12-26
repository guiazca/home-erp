# 13 — Matriz funcional

Referência: `origin/main` em `0f8d6547`. Identificadores `FIN-nnn` em
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md).

## Estados usados

| Estado | Significado nesta auditoria |
| --- | --- |
| VALIDADO | há teste de integração lido que afirma o comportamento, e passou nesta auditoria |
| IMPLEMENTADO | o código existe e os testes do fluxo passam, mas os testes só foram avaliados pelos títulos |
| DEFEITO | defeito confirmado, por execução ou por análise estática |
| PARCIAL | parte da funcionalidade existe |
| AUSENTE | não existe |

Nenhuma linha foi verificada num browser. A coluna «Web» diz se existe ecrã.

## 1. Movimentos e livro

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Livro com soma zero por moeda | interno (`LedgerService`) | — | VALIDADO na aplicação | FIN-005 |
| Despesa | `POST /finance/transactions/expense` | sim | VALIDADO | FIN-009, FIN-047 |
| Receita | `POST …/income` | sim | VALIDADO | FIN-009, FIN-047 |
| Transferência, incluindo entre moedas | `POST …/transfer` | sim | VALIDADO | FIN-020 |
| Reembolso em cartão | `POST …/card-refund` | sim | VALIDADO | — |
| Pagamento de fatura de cartão | `POST …/card-payment` | sim | VALIDADO | FIN-009 |
| Compra a prestações | `POST …/installment-purchase` | sim | **DEFEITO** | FIN-002, FIN-027 |
| Lista, pesquisa, paginação | `GET /finance/transactions` | sim | IMPLEMENTADO | — |
| Cancelamento | `DELETE …/:id` | sim | VALIDADO | FIN-019 |
| Correção de despesa manual | `POST …/:id/correct` | sim | VALIDADO | — |
| Correção de despesa importada | idem | sim | **DEFEITO** | FIN-001 |
| Correção de receita, transferência, cartão | — | — | AUSENTE | — |
| Recategorização | `PATCH …/:id/category` | sim | VALIDADO | FIN-017 |
| Responsável por movimento | `PATCH …/:id/responsible` | não | IMPLEMENTADO | — |
| Emparelhar transferência | `POST /finance/transfers/pair` | sim | VALIDADO | FIN-017 |
| Desemparelhar | `POST /finance/transfers/:id/unpair` | **não** | VALIDADO na API | FIN-018, FIN-050 |
| Ligações de reembolso | `/finance/refunds/*` | sim | VALIDADO | — |
| Acerto de saldo como movimento | — | — | AUSENTE | — |

## 2. Contas, categorias, orçamento, câmbio

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Contas: criar, editar, arquivar, reativar | `/finance/accounts` | sim | VALIDADO | FIN-021, FIN-023, FIN-024, FIN-048 |
| Saldo de hoje e saldo previsto | `GET /finance/accounts` | sim | VALIDADO | FIN-011 |
| Encerrar conta | — | — | AUSENTE | FIN-030 |
| Categorias: criar, editar, arquivar | `/finance/categories` | **só criar, dentro da importação** | PARCIAL | FIN-022 |
| Regras de categorização | `/finance/categorization/rules` | criar, ativar, apagar | PARCIAL | FIN-022 |
| Orçamento mensal por categoria | `/finance/budgets` | sim | VALIDADO | FIN-032 |
| Taxas de câmbio de relatório | `/finance/exchange-rates` | sim | VALIDADO | — |

## 3. Cartões

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Cartões de crédito: criar, editar, arquivar | `/finance/cards` | sim | IMPLEMENTADO | FIN-030 |
| Faturas: atribuição, recálculo, estado | interno e `GET :id/statements` | sim | VALIDADO (estado por data) | — |
| Detalhe da fatura | `GET /finance/cards/statements/:statementId` | **não** | IMPLEMENTADO | FIN-042 |
| Movimentos sem fatura | `…/unassigned-movements` | sim | IMPLEMENTADO | — |
| Compra em moeda estrangeira | `POST …/expense` com valor original | parcial | PARCIAL | — |
| Cartões alimentação: visão geral | `GET /finance/benefit-cards` | sim | **DEFEITO** | FIN-003 |
| Cartões alimentação: carregamento, compra, estorno | `/finance/benefit-cards/:id/*` | sim | IMPLEMENTADO | FIN-009 |
| Importação de extrato de benefícios | idem | sim | IMPLEMENTADO | FIN-057 |

## 4. Contas a pagar, contratos, recorrências

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Criar fatura de serviço | `POST /finance/bills` | sim | IMPLEMENTADO | FIN-004, FIN-049 |
| Corrigir, anular, detetar duplicado de fatura | — | — | **AUSENTE** | FIN-004 |
| Ligar e desligar pagamento | `/finance/bills/:id/payments` | sim | VALIDADO | FIN-049 |
| Regularização de fatura | `/finance/bills/:id/adjustments` | sim | VALIDADO | — |
| Conferência a três níveis | `/finance/bills/:id/audit` | sim | IMPLEMENTADO | — |
| Variação face à fatura anterior | `GET :id/variance` | sim | IMPLEMENTADO | FIN-043 |
| Contratos e preços datados | `/finance/contracts` | sim | VALIDADO (concorrência) | FIN-044 |
| Fornecedores | `/finance/providers` | sim | IMPLEMENTADO | — |
| Recorrências: criar, editar, pausar, terminar | `/finance/recurring` | sim | **DEFEITO** (ecrã) | FIN-046, FIN-040, FIN-051 |
| Geração de cobranças | trabalho em segundo plano | — | IMPLEMENTADO | FIN-034 |
| Liquidar cobrança | `POST charges/:id/match` | sim | VALIDADO | FIN-049 |
| Descartar cobrança | `POST charges/:id/dismiss` | sim | IMPLEMENTADO | — |
| Liquidação parcial; reverter descarte | — | — | AUSENTE | — |
| Contas a receber | — | — | AUSENTE | — |
| Juros, multas, descontos | — | — | AUSENTE | — |

## 5. Calendário, relatórios, exportações

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Calendário financeiro | `GET /finance/calendar` | sim | IMPLEMENTADO | FIN-053 |
| Projeção mensal | `GET /finance/calendar/projection` | sim | **DEFEITO** | FIN-012 |
| Prazos e obrigações fiscais | `/finance/calendar/alerts`, `/fiscal-catalogue` | sim | IMPLEMENTADO | — |
| Eventos manuais | `/finance/calendar/events` | sim | IMPLEMENTADO | FIN-058 |
| Dashboard | `GET /finance/dashboard` | sim | IMPLEMENTADO | FIN-010, FIN-011 |
| Relatório mensal e anual | `/finance/reports/*` | sim | IMPLEMENTADO | FIN-010 |
| Relatório de saldos | idem | sim | IMPLEMENTADO | FIN-011 |
| Exportação CSV e JSON | `/finance/reports/export/*` | CSV | IMPLEMENTADO | FIN-038 |
| Importação de dados exportados | — | — | AUSENTE | — |

## 6. Importação, inbox, documentos

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Carregar extrato CSV, OFX | `/finance/imports` | sim | IMPLEMENTADO | FIN-013, FIN-016 |
| Carregar extrato PDF | idem | sim | PARCIAL (só formato sintético) | FIN-016 |
| Deteção de duplicados | interno | sim | VALIDADO para o caso simples; **DEFEITO** | FIN-001, FIN-006, FIN-014 |
| Confirmação em segundo plano | `confirm` | sim | IMPLEMENTADO | FIN-015, FIN-036 |
| Ligar linha a movimento manual | idem | sim | IMPLEMENTADO | — |
| Linha de pagamento de cartão | idem | sim | IMPLEMENTADO | — |
| Eliminar lote; retenção de ficheiros | — | — | AUSENTE | FIN-036 |
| Atenção (inbox) | `/finance/inbox/*` | sim | IMPLEMENTADO | FIN-037, FIN-056 |
| Documentos fiscais por QR | `/finance/documents/inbox/*` | aprovar e rejeitar | IMPLEMENTADO | FIN-007, FIN-049 |
| Anexos | `platform/attachments` | sim | IMPLEMENTADO | FIN-039 |

## 7. Investimentos

| Funcionalidade | Rota | Web | Estado | Issues |
| --- | --- | --- | --- | --- |
| Carteiras e ativos (registo) | `/finance/investments/*` | sim | IMPLEMENTADO | — |
| Posições, compras e vendas, cotações, rendimentos | — | — | AUSENTE | — |

## 8. Transversal

| Funcionalidade | Estado | Issues |
| --- | --- | --- |
| Autenticação e sessão | IMPLEMENTADO; guard com teste por reflexão | — |
| Isolamento entre households | VALIDADO nos fluxos com teste negativo | — |
| Papéis: escreve ou só lê | VALIDADO; sem permissões por operação | — |
| Visibilidade por titular | desativada por decisão (ADR-0050) | FIN-030 |
| Trilho de auditoria | PARCIAL: completo para movimentos, sem valores no resto | FIN-021 |
| Idempotência | PARCIAL: por DTO, opcional | FIN-002, FIN-009 |
| Ferramentas MCP de leitura | **DEFEITO** em três | FIN-008 |
| Migrations | VALIDADO por execução numa base vazia | FIN-033 |

## 9. Resumo

Das cerca de 80 linhas desta matriz: 6 têm defeito confirmado que afeta o resultado (prestações,
correção de importada, visão geral de benefícios, formulário de recorrências, projeção, três
ferramentas MCP), cerca de 15 estão ausentes, 6 estão parciais, e as restantes estão implementadas,
perto de metade com validação por teste de integração lido.
