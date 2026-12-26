# 11 — Revisão de desempenho

Referência: `origin/main` em `0f8d6547`. Caminhos relativos a `apps/api/`. Identificadores `FIN-nnn`
em [15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md).

## 1. Limite desta revisão

**Não foi feita nenhuma medição.** Não há perfis, planos de execução (`EXPLAIN`) nem testes de carga
feitos nesta auditoria. Tudo o que se segue é raciocínio sobre o código e está classificado como
risco potencial. As suites completas correram em tempos normais num portátil, o que só mostra que não
há problema com volumes de teste.

## 2. Contexto de volume

Um household com uso intenso gera alguns milhares de movimentos por ano. Com esse volume, uma
leitura que percorra todo o histórico demora anos a tornar-se perceptível. As observações abaixo são
por isso de prioridade baixa, exceto se o sistema vier a servir vários households com muito
histórico.

## 3. Leituras cujo custo cresce com o histórico

| Leitura | Onde | Comportamento |
| --- | --- | --- |
| Lista de contas com saldos | `src/modules/finance/accounts/accounts.service.ts:61-80` | agrega todos os lançamentos de todas as contas em cada pedido |
| Lista de cartões com dívida | `src/modules/finance/cards/cards.service.ts:88-137` | idem, por cartão |
| Calendário e comprometido | `src/modules/finance/recurring/bill-substitution.ts:54-99`; `recurring.service.ts:677-756` | lê todas as faturas e cobranças do household |
| Visão geral de cartões alimentação | `src/modules/finance/benefit-cards/benefit-cards.service.ts:281-296` | lê todos os movimentos do cartão |
| Tendência de saldo no dashboard | `src/modules/finance/dashboard/dashboard.controller.ts:107-151` | um `groupBy` por mês |
| Relatório mensal e anual | `src/modules/finance/reports/reports.service.ts:93-139` | carrega os movimentos do período e agrega em memória |
| Exportação | `reports.service.ts:146-204` | até cinco anos em memória, sem `stream` |
| Candidatos a emparelhamento | `src/modules/finance/transfers/transfer-pairing.service.ts:186-235` | consultas por candidato |

O saldo derivado é uma escolha de correção (elimina divergências entre saldo e movimentos) e deve ser
mantido. Se algum dia pesar, a solução é um saldo de fecho por período, não um saldo corrente
gravado.

## 4. Índices

Faltam índices em várias chaves estrangeiras usadas em consultas e em `ON DELETE SET NULL`
(`prisma/finance.prisma:472-476,505-507,660-661,708,867-868,1218,1261`). Sem dados de volume não é
possível dizer quais valem o custo de escrita. Ver [07-DATABASE-REVIEW.md](07-DATABASE-REVIEW.md),
secção 5.

## 5. O que está bem

- Paginação por cursor em todas as listas longas, sem `OFFSET`.
- Criação de prestações e de linhas de importação em lote, não uma a uma.
- Varrimento de contratos por lotes com cursor estável e uma transação por fatura.
- Recalculo de faturas de cartão limitado ao cartão afetado, sob lock consultivo.
- Transações curtas; a única longa é o carregamento de um extrato (limite de 60 s), com teto de 5000
  linhas.
- Há um teste de carga de prestações (`prf-003-installment-load.itest.ts`), embora só afirme que a
  operação não falha (FIN-028).

## 6. Frontend

Sem medição. Listas paginadas; `staleTime` de 30 s reduz pedidos repetidos. Os componentes de mais de
mil linhas (FIN-060) voltam a desenhar-se por inteiro a cada alteração de estado, o que não foi
observado como problema.

## 7. Recomendações

1. Antes de qualquer otimização, medir com um volume sintético de dez anos de uso (FIN-029).
2. Só depois decidir índices e eventual saldo de fecho por período.
3. Passar a exportação a `stream` se o período máximo se mantiver em cinco anos.

**Nota: 7 em 10**, com a ressalva de que assenta só em leitura.
