# 03 — Revisão de arquitetura

Referência: `origin/main` em `0f8d6547`. Os identificadores `FIN-nnn` remetem para
[15-ISSUES-BACKLOG.md](15-ISSUES-BACKLOG.md).

## 1. Forma geral

| Camada | Onde | Observação |
| --- | --- | --- |
| Apresentação | `apps/web/src/modules/finance/pages/` (React, react-query) | Sem regras financeiras próprias; ver [09](09-FRONTEND-REVIEW.md) |
| Interface HTTP | `apps/api/src/modules/finance/*/*.controller.ts` (NestJS) | DTO com `class-validator`; `ValidationPipe` global com `forbidNonWhitelisted` |
| Aplicação | `*.service.ts` de cada submódulo | Regras de negócio e orquestração; transações Prisma |
| Domínio puro | ficheiros sem dependência do Prisma: `shared/money.ts`, `shared/dates.ts`, `refunds/refund-amounts.ts`, `cards/statement-math.ts`, `imports/duplicate-rule.ts`, `calendar/events.ts`, `exchange-rates/rate-policy.ts`, `transfers/transfer-pairing.ts` | Testável sem base de dados; é onde estão os cálculos |
| Infraestrutura | Prisma (`platform/prisma`), armazenamento (`platform/storage`), PostgreSQL com esquemas `core` e `finance` | Sem repositórios: os serviços usam o cliente Prisma diretamente |
| Transversal | `platform/auth` (guard global), `platform/http` (erros, correlação), `platform/visibility` | Ver [08](08-SECURITY-REVIEW.md) |

O módulo financeiro são 22 submódulos em `apps/api/src/modules/finance/`, sem módulo agregador
(cada um é registado em `app.module.ts`). Não há camada de repositório nem entidades de domínio
com comportamento; o projeto assume-o («não se criam camadas que não resolvam um problema atual»,
`AGENTS.md`). Para a dimensão atual a escolha é defensável.

## 2. O que a arquitetura faz bem

- **Um único ponto de escrita no livro.** Todos os `Posting` são criados por
  `LedgerService.createTransaction` / `createTransactionsBatch` (`ledger/ledger.service.ts:72`, `:146`).
  A soma zero por moeda, a posse das contas e das categorias e o estado das contas são verificados aí,
  e não em cada chamador. A única escrita posterior num `Posting` é a mudança de `categoryId` na
  recategorização (`transactions/transactions.service.ts:1548`), com revisão.
- **Saldo nunca materializado.** O saldo de uma conta é sempre `saldo inicial + Σ lançamentos`
  (`accounts/accounts.service.ts:61-109`). Elimina por construção a classe de defeitos «pagamento
  registado, saldo não atualizado». As faturas de cartão têm totais materializados, mas são
  recalculados a partir dos lançamentos sob lock do cartão (`cards/cards.service.ts:526-579`).
- **Reembolsos e pagamentos de faturas como ligações**, não como lançamentos adicionais
  (`transaction_refund_links`, `bill_payments`): desfazer uma ligação não toca no livro.
- **Cálculo em funções puras**, separado da orquestração, com testes sem mocks.
- **Regras de autorização e de household no backend**, com guard global de falha fechada; o
  frontend só esconde controlos.
- **Dependências entre módulos explícitas e num só sentido** na maior parte dos casos:
  `ledger` ← `transactions` ← (`imports`, `transfers`, `benefit-cards`, `documents`); `cards` e
  `refunds` são usados por `transactions`.

## 3. Problemas arquiteturais

| # | Problema | Evidência | Impacto | Issue |
| --- | --- | --- | --- | --- |
| A1 | Os invariantes centrais (soma zero, moeda do lançamento = moeda da conta, imutabilidade) existem só na aplicação | Nenhum trigger nas 50 migrations; `ledger.service.ts:19-23` | Sem rede de segurança para qualquer caminho futuro fora do `LedgerService` | FIN-005 |
| A2 | Idempotência não é mecanismo de plataforma: é um campo opcional em alguns DTO, reimplementado em três serviços com regras de comparação diferentes | `shared/idempotent-write.ts`; `transactions.service.ts:1655-1750`; `benefit-cards.service.ts:1081-1122`; `calendar` | Uma rota nova fica desprotegida por omissão; foi o que aconteceu à compra parcelada | FIN-002, FIN-009 |
| A3 | «Corrigir» é «cancelar + criar» e cada relação do movimento tem de ser transportada à mão | `transactions.service.ts:1342-1376` não chama `carryImportedLines`; o emparelhamento chama | Cada nova relação (linha importada, anexos, responsável, etiquetas) é um defeito latente na correção | FIN-001 |
| A4 | Duas definições de «receita/despesa do mês» e três de «saldo» | `dashboard.controller.ts:176-294` contra `reports.service.ts:93-139`; `reports.service.ts:250-391`, `dashboard.controller.ts:107-151`, `accounts.service.ts:47-115` | Números diferentes para a mesma pergunta | FIN-010, FIN-011 |
| A5 | Trilho de auditoria sem utilitário central: cerca de 60 chamadas diretas a `tx.auditEvent.create`, cada uma decide o que grava | `core.prisma:355-381`; pesquisa em `modules/finance` | Cobertura e conteúdo desiguais (valores antes/depois só em alguns) | FIN-021 |
| A6 | Camada de visibilidade por titular inativa mas chamada em quase todos os controllers | `platform/visibility/holder-visibility.ts:23-25` devolve sempre «vê tudo» (ADR-0050) | Sugere uma proteção que não existe; custo de leitura sem benefício | FIN-030 |
| A7 | Respostas que devolvem a entidade Prisma tal como está | `accounts.service.ts:136-143`, `categories.controller.ts:84`, `transactions.service.ts:1287-1290` | Contrato público acoplado ao schema; contraria a regra do `AGENTS.md` | FIN-023 |
| A8 | `transactions.service.ts` com 1751 linhas e dez responsabilidades; `CategoriesService` dentro do ficheiro do controller | — | Superfície de revisão grande no ficheiro mais crítico | FIN-031 |
| A9 | Estruturas criadas e sem uso: fila `core.jobs`, `core.outbox_events`, estados `PLANNED`/`PENDING`/`RECONCILED`, tipos `ADJUSTMENT`/`OPENING_BALANCE`, `AccountStatus.CLOSED` | `platform/jobs/postgres-job-queue.ts` sem consumidor; pesquisa por escritas | Filtros de estado já divergem entre módulos (orçamentos excluem `PLANNED`, saldos não) | FIN-030 |
| A10 | Pressuposto de processo único nos trabalhos em segundo plano | `imports.service.ts:495-502`; `recurring/charge-top-up.ts` | Correto hoje; frágil se a API passar a ter mais de uma instância | FIN-034 |

## 4. Regras de negócio no frontend

Não foi encontrada nenhuma regra financeira ou decisão de autorização aplicada só no cliente.
Ver [09-FRONTEND-REVIEW.md](09-FRONTEND-REVIEW.md), secção 3.

## 5. Pontos únicos de falha

- `LedgerService` é, por desenho, o ponto único de escrita. É uma força enquanto for o único;
  nada na base de dados obriga a que continue a ser (A1).
- `GET /finance/benefit-cards` percorre todos os cartões do household: um cartão em estado que o
  cálculo de validade não prevê derruba o ecrã inteiro (FIN-003, confirmado por execução).
- Migrations aplicadas no arranque do contentor (`deploy/api-entrypoint.sh`): uma migration que
  falhe impede o arranque. O procedimento de atualização exige backup prévio
  (`docs/operations/18-atualizacao-e-rollback.md`), mas o texto do invariante I13 diz outra coisa
  (FIN-033).

## 6. Recomendações, por ordem

1. Fazer da correção um transporte completo das relações do movimento, ou recusá-la para movimentos
   importados (FIN-001).
2. Idempotência obrigatória e uniforme em todas as rotas que criam dinheiro, com a chave guardada
   junto de um resumo canónico do pedido (FIN-002, FIN-009).
3. Trigger diferido de soma zero e de imutabilidade em `finance.postings` (FIN-005). É uma alteração
   ao modelo de dados: decisão do proprietário, com ADR.
4. Uma só função de seleção «movimento que conta» partilhada por dashboard, relatórios e orçamentos
   (FIN-010, FIN-011).
5. Um utilitário único de auditoria que receba «antes» e «depois» (FIN-021).

Não se recomenda introduzir repositórios, entidades de domínio ricas nem reescritas: nenhum dos
defeitos encontrados resulta da ausência dessas camadas.
