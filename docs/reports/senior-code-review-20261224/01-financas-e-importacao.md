# Dia 1 — Finanças e importação

> **Complemento:** o que este documento deixou por ler foi coberto no dia 1b, em
> [01b-financas-e-importacao-complemento.md](01b-financas-e-importacao-complemento.md), que também
> corrige ou precisa os achados FIN-14, FIN-22, FIN-24, IMP-R18 e IMP-T07.

**Data:** 24/12/2026
**Commit revisto:** `origin/main` em `8c52a2562464823aa13803e32012f82124831105`
**Natureza:** relatório de revisão. Nenhum código, teste ou configuração foi alterado.

## Como ler este documento

- **Método.** Dois subagentes leram o código em paralelo (um para finanças, um para
  importação), a partir das regras do projeto e não de conclusões. Os achados de
  severidade alta foram depois relidos no código pela sessão principal.
- **Nada foi executado.** Nem a suite de testes, nem migrations, nem a aplicação.
  Todos os achados resultam de leitura de código. «Confirmado» significa que o
  caminho foi seguido de ponta a ponta na leitura (chamadores, guards, restrições
  da base de dados), **não** que o defeito foi reproduzido.
- **Estado de cada achado.**
  - *Confirmado (sessão principal)*: relido e seguido no código pela sessão principal.
  - *Confirmado (subagente)*: seguido pelo subagente; a sessão principal não o releu.
  - *Plausível*: caminho não seguido até ao fim; indica-se o que falta verificar.
- **Caminhos.** `fin/` abrevia `apps/api/src/modules/finance/`. Os restantes são
  relativos à raiz do repositório.

## Resumo

Não foi encontrado nenhum defeito crítico. O núcleo está sólido: não há aritmética
monetária com `number`/`float` no âmbito revisto, as leituras por identificador
filtram por `householdId`, o livro tem um único caminho de escrita, e o cancelamento
nunca apaga linhas.

Os problemas concentram-se à volta do livro, não dentro dele:

| # | Achado | Severidade | Estado |
| --- | --- | --- | --- |
| FIN-01 | Corrigir uma despesa desfaz em silêncio o pagamento da fatura e a ligação à cobrança recorrente | Alto | Confirmado (sessão principal) |
| IMP-R01 | Reler um lote OFX/PDF mostra erros falsos em linhas válidas | Alto | Confirmado por leitura (sessão principal), não executado |
| IMP-R02 | Um OFX com várias contas/extratos é fundido numa só conta | Alto | Confirmado (sessão principal) |
| FIN-02 | Rotas de criação sem chave de idempotência (parcelamentos, pagamento de cartão, faturas) | Médio | Confirmado (subagente) |
| FIN-03 | Linhas Prisma devolvidas diretamente como resposta da API | Médio | Confirmado (subagente) |
| FIN-04 | `recategorize` reescreve uma linha lançada com rasto fraco | Médio | Confirmado (subagente) |
| IMP-R04 | Bancos que regeneram o FITID por descarga anulam a deduplicação | Médio | Plausível |
| IMP-R05 | Separador decimal errado transforma milhares em decimais | Médio | Confirmado (subagente) |
| IMP-R07 | Linha descartada como duplicada fecha o lote sem saída | Médio | Confirmado (subagente) |

Contagem: 3 altos, cerca de 20 médios ou médio/baixo, e os restantes baixos. Total: 28
achados de finanças, 18 de importação e 15 sobre a qualidade dos testes.

---

## 1. Finanças

### FIN-01 — Corrigir uma despesa desfaz o pagamento da fatura e a ligação à cobrança — **alto** — confirmado (sessão principal)

- **Onde:** `fin/transactions/transactions.service.ts:1346-1362` (`assertCorrectable`),
  `:1267` (`releaseCharge`), `fin/contracts/bill-settlement.ts:92-95`
  (`activePayments`), `fin/contracts/contract-audit.service.ts:135-170` (`linkPayment`).
- **O quê.** O comentário de `correct()` (`:1303-1309`) diz que faturas estão fora do
  âmbito e são recusadas. O guard testa `existing.billId`:

  ```ts
  const outOfScope =
    existing.kind !== 'EXPENSE' || existing.status === 'CANCELLED' ||
    existing.cardStatementId !== null || existing.installmentId !== null ||
    existing.billId !== null ||
    existing.reversalOfId !== null || existing.benefitValidUntil !== null;
  ```

  A ligação entre fatura e pagamento vive em `bill_payments` desde a migration
  `20261126200000_bill_payments` («The old "transactions"."billId" column is left
  untouched»). `linkPayment` só cria `billPayment`. Na leitura não encontrei nenhum
  chamador que passe `billId` ao `LedgerService`. O guard também não olha para
  `expectedChargeId`.
- **Cenário.** Uma despesa de 80,00 está ligada à fatura B e emparelhada com a
  cobrança C. O utilizador corrige a descrição.
  1. `cancelInTx` cancela o original. A linha de `bill_payments` fica na transação
     cancelada e `activePayments` filtra `status != CANCELLED`: B volta a estar por
     pagar no calendário, no dashboard e no orçamento comprometido.
  2. `releaseCharge` repõe C em `EXPECTED`; mais tarde é assinalada como em falta.
  3. A despesa nova não leva nenhuma das duas ligações. Sem erro, sem aviso.
- **Porque importa.** Os totais de obrigações ficam errados depois de uma operação
  documentada como segura. Os saldos das contas continuam certos.
- **Recomendação.** Recusar (ou transportar as ligações) quando existem
  `billPayments` ou `expectedChargeId`. Retirar o teste morto de `billId` aqui e em
  `fin/transfers/transfer-pairing.service.ts:476`.
- **Lacuna de teste.** `apps/api/test/integration/transaction-correction.itest.ts`
  não tem caso com fatura nem com cobrança (pesquisa por «bill» e «charge» sem
  resultados).
- **Não verificado.** Se existem linhas antigas com `transactions.billId` preenchido.

### FIN-02 — Rotas de criação sem chave de idempotência, ou com chave opcional — **médio** — confirmado (subagente)

- **Parcelamento:** `CreateInstallmentDto` (`fin/transactions/transactions.controller.ts:94-105`)
  não tem chave; `createInstallmentPurchase` (`transactions.service.ts:836-984`) não
  tem repetição segura. Um POST reenviado cria um segundo plano com N despesas de
  cartão. É a classe já catalogada CON-008/UI-003, ainda presente.
- **Pagamento de cartão:** `PayCardDto:70-73` só exige a chave com `allowExcess`. Um
  pagamento parcial submetido duas vezes (50 de 420) é lançado duas vezes; a
  verificação de duplicados FIN-016 só olha para linhas `EXPENSE`.
- **Faturas:** `POST finance/bills` não tem chave nem restrição única (ver FIN-14).
- **Recomendação.** Tornar a chave obrigatória nas duas primeiras, reutilizando
  `idempotentWrite`.

### FIN-03 — Linhas Prisma devolvidas diretamente como resposta da API — **médio** — confirmado (subagente)

Viola a regra «Nunca» do AGENTS.md sobre expor modelos Prisma como contrato público.

- `GET finance/accounts/:id` → `AccountsService.findVisible`
  (`fin/accounts/accounts.service.ts:128-135`): `FinancialAccount` completo mais
  `institution`, incluindo `iban`, `extraIdentifiers` e `householdId`.
- `POST`/`PATCH finance/accounts` (`accounts.service.ts:254, 361`).
- `POST`/`PATCH finance/cards` (`fin/cards/cards.service.ts:235, 308`).
- `POST finance/bills` (`fin/bills/bills.service.ts:289`).
- `POST finance/recurring` (`fin/recurring/recurring.service.ts:269`).
- `DELETE finance/transactions/:id` (`transactions.service.ts:1300`).
- `POST`/`PATCH finance/categories` (`fin/categories/categories.controller.ts:71, 94`).
- `PATCH finance/inbox/:id/resolve|snooze` (`fin/inbox/inbox.controller.ts:176-205, 328-337`).

Qualquer coluna nova passa a ser enviada aos clientes sem decisão. **Recomendação:**
apresentadores explícitos, como a maioria dos outros endpoints já tem.

### FIN-04 — `recategorize` reescreve uma linha lançada com rasto fraco — **médio** — factos confirmados (subagente); a leitura do I8 é interpretação

- **Onde:** `transactions.service.ts:1436-1508`.
- `posting.categoryId` é atualizado no sítio. Ao contrário do cancelamento e da
  atribuição a extrato, não é escrita nenhuma `TransactionRevision`. O evento de
  auditoria guarda os **nomes** das categorias em texto livre
  (`reason: 'Categoria: X → Y'`, linha 1502), não os identificadores: depois de uma
  mudança de nome o histórico não se reconstrói.
- Uma transação `CANCELLED` também pode ser recategorizada (não há verificação de estado).
- **Consequência.** Relatórios de meses fechados mudam retroativamente. O I8 pede
  evento de correção ligado ao estado anterior.
- **Recomendação.** Escrever revisão com `snapshotOf`, pôr identificadores na
  auditoria, recusar linhas canceladas. Ver também a contestação ao ADR-0019 na secção 5.

### FIN-05 — Cancelar um carregamento deixa a ligação confirmada à origem, sem saída — **médio/baixo** — confirmado por leitura (subagente)

- **Onde:** `fin/benefit-cards/benefit-cards.service.ts:645-650, 747-762`;
  `cancelInTx` (`transactions.service.ts:1222-1301`) não toca em `benefitTopUpLink`.
- **Cenário.** O carregamento T1 é confirmado contra a transferência bancária B. T1 é
  cancelado e reintroduzido como T2. Confirmar T2↔B devolve 409
  `BENEFIT_LINK_ALREADY_CONFIRMED`, porque a consulta de conflito ignora o estado do
  outro carregamento. A ligação de T1 também não pode ser rejeitada: `matchesWith`
  só lista carregamentos não cancelados, logo 404.
- **Recomendação.** Libertar as ligações em `cancelInTx`, ou ignorar ligações cujas
  transações estão canceladas.

### FIN-06 — `resolve` e `snooze` da caixa de entrada são ler-depois-escrever sem condição — **médio/baixo** — confirmado (subagente)

- **Onde:** `fin/inbox/inbox.controller.ts:176-205` (resolve), `:328-337` (snooze).
- Nenhum verifica o estado atual. Resolver um item resolvido reescreve `resolvedAt`,
  `resolvedBy` e `resolution`. Adiar um item `RESOLVED` ou `DISMISSED` põe-no em
  `SNOOZED` e ele reaparece como aberto quando a data passa.
- `snooze` corre fora de transação e não escreve evento de auditoria.
- `answer()`, na mesma classe, faz isto bem com `updateMany` condicional.

### FIN-07 — O bloqueio do cartão e o bloqueio da linha são tomados nas duas ordens — **baixo/médio** — plausível (seguido na leitura, não reproduzido)

- **Linha, depois cartão:** `cancel` (`transactions.service.ts:1211`, depois
  `recalculateStatement` em 1296-1298), `correct`, `assignMovement`
  (`fin/cards/cards.service.ts:637`, depois `:648`).
- **Cartão, depois linha:** `recordCardRefund` (`resolveStatement` em `:339`, depois
  `refunds.linkInTx` → `FOR UPDATE` na compra em `:358`).
- **Cenário.** Cancelar a compra P enquanto se regista um reembolso de cartão que
  nomeia P gera deadlock; o PostgreSQL aborta uma das duas com 40P01. Só o P2028
  está mapeado em `platform/http/problem-details.filter.ts`, pelo que o cliente
  recebe provavelmente um 500 genérico. Sem corrupção de dados.
- A «ordem única» do ADR-0027 não menciona o bloqueio do cartão (ADR-0021 §5) nem os
  bloqueios das contas.
- **Recomendação.** Tomar o bloqueio da compra antes de `resolveStatement` em
  `recordCardRefund` e escrever a ordem combinada.
- **Por verificar.** O ramo por omissão do filtro de erros; a janela real sob carga.

### FIN-08 — O dashboard converte «hoje» para o fuso do agregado duas vezes — **baixo** — confirmado (subagente)

- **Onde:** `fin/dashboard/dashboard.controller.ts:47, 234`; `fin/calendar/calendar.service.ts:79`.
- `DashboardService` passa `householdToday()` (data civil à meia-noite UTC) como
  `now` a `CalendarService.events`, que aplica `todayIn(timezone, now)` de novo.
- **Cenário.** Num fuso a oeste de UTC (por exemplo `America/Sao_Paulo`), o «hoje»
  do calendário dentro do dashboard é ontem: um extrato fechado ontem aparece como
  previsão no dashboard e como confirmado no ecrã do calendário.
- Os totais não são afetados. `Europe/Lisbon` não é afetado.

### FIN-09 — `balanceTrend` omite contas que os relatórios e a lista incluem — **baixo/médio** — confirmado (subagente)

- **Onde:** `dashboard.controller.ts:117` contra `fin/reports/reports.service.ts:259-261`.
- A tendência exclui uma conta em qualquer mês anterior a `openingBalanceDate`, mesmo
  que tenha movimentos nesse mês. `reports.balances` inclui-a, e `listWithBalances`
  inclui-a sempre. O comentário do dashboard afirma «Mesma regra de `listWithBalances`».
- **Cenário.** Uma conta criada hoje, com histórico de outubro importado, desaparece
  (com os seus movimentos) dos pontos de outubro e novembro da tendência.
- **Armadilha relacionada (comportamento intencional, fixado por
  `accounts-current-balance.itest.ts:176`).** O saldo inicial é somado por inteiro
  qualquer que seja a data, e os movimentos anteriores a ela também contam.
  Introduzir o saldo real de hoje e depois importar extratos antigos conta a dobrar.
  Nada avisa.

### FIN-10 — A «concorrência otimista» das contas não o é — **baixo** — confirmado (sessão principal)

- **Onde:** `fin/accounts/accounts.service.ts:281-289`; `accounts.controller.ts:48`.
- A comparação é feita antes da transação (verificar-depois-escrever).
- Tolera 1 s de diferença «for clock drift», embora os dois instantes venham do
  mesmo servidor.
- `expectedUpdatedAt` só tem `@IsString`: `new Date('x')` dá `NaN`, `NaN > 1000` é
  falso e a verificação é saltada em silêncio.
- **Recomendação.** Validar o formato ISO e usar `updateMany where updatedAt = esperado`.

### FIN-11 — `assertVisibleCard` substitui o seu próprio filtro de `id` — **baixo, latente** — confirmado (sessão principal)

- **Onde:** `fin/benefit-cards/benefit-cards.service.ts:972`.

  ```ts
  where: { id, householdId, type: TYPE, ...(hidden.length ? { id: { notIn: hidden } } : {}) }
  ```

- Com qualquer conta oculta, o `spread` substitui `id` e a verificação passa para
  qualquer cartão do agregado. Hoje é inalcançável porque, segundo o subagente, o
  ADR-0050 faz `hiddenAccountIds` devolver sempre `[]` (não reli essa função). Passa
  a ser um defeito real no dia em que voltar uma política por titular.

### FIN-12 — A estimativa da última cobrança em `ARREARS` ignora as casas da moeda — **baixo** — confirmado (subagente)

- **Onde:** `fin/recurring/end-plan.ts:100`.
- `toDecimalPlaces(2, ROUND_HALF_UP).toFixed(2)` para todas as moedas; no resto do
  código usa-se `minorUnits()` e `HALF_EVEN`.
- **Cenário.** Uma regra em JPY de 1000/mês cancelada ao fim de 10 dias guarda uma
  cobrança esperada de 333,33 JPY.

### FIN-13 — `matchCharge` não escreve auditoria nem recebe autor — **baixo/médio** — confirmado (subagente)

- **Onde:** `fin/recurring/recurring.service.ts:788-909`; `recurring.controller.ts:149-158`.
- Liga uma transação a uma cobrança e pode abrir uma divergência, sem `auditEvent`.

### FIN-14 — As faturas não têm proteção contra duplicados — **médio/baixo** — ausência de restrição confirmada (subagente); efeito a jusante plausível

- **Onde:** `apps/api/prisma/finance.prisma`, modelo `Bill` (linhas 826-868);
  `fin/bills/bills.service.ts:162-291`.
- Sem `unique` em `(householdId, providerId, billNumber)` e sem chave de idempotência.
- Uma fatura duplicada faz provavelmente `assignBills` consumir também a cobrança do
  período seguinte, inflacionando os compromissos. **Não foi seguido até ao fim.**
- `create` também não verifica que as linhas somam o total, nem que `dueDate >= issueDate`.

### FIN-15 — `analyseBill` reporta um alerta que não criou — **baixo** — confirmado (subagente)

- `bills.service.ts:675` sai cedo dentro da transação quando o alerta já existe;
  `:728` devolve na mesma `{ discrepancies: 1 }`.
- O limiar de 15 % em `:657` é um número mágico.

### FIN-16 — `actorType: 'HUMAN'` fixo nas 50 escritas de auditoria de finanças — **baixo/médio** — plausível

- Os serviços só recebem `actorId`. `document-inbox.service.ts` passa o tipo real.
- **Por verificar (dias 2 e 4):** se escritas por token de API ou por MCP (ADR-0038)
  chegam a estes serviços e ficam registadas como humanas.
- `revokeStaleAdjustments` usa `SYSTEM` juntamente com um `actorId`.

### FIN-17 — Alertas de validade de saldo e de «sem categoria» deduplicados por verificar-depois-criar — **baixo** — confirmado (subagente)

- **Onde:** `fin/inbox/inbox.controller.ts:356-399` e `:420-470`.
- Os de validade são deduplicados pelo **texto do título**, uma cadeia já traduzida:
  mudar o idioma da instalação duplica-os.
- Só `OPEN` e `SNOOZED` contam como existentes, pelo que um alerta resolvido é
  recriado na execução seguinte. Coincide com o comentário do código e é
  provavelmente intencional, mas torna «resolver» inútil para este tipo.
- Sem transação nem restrição única: duas execuções concorrentes duplicam ambos.

### FIN-18 — Criação de categorias sem validação — **baixo** — confirmado (subagente)

- **Onde:** `fin/categories/categories.controller.ts:53-73, 16-30`.
- O tipo do filho não é comparado com o do pai.
- A profundidade não é verificada e `tree()` só desenha dois níveis: um neto nunca aparece.
- Nomes de raiz podem repetir-se (o índice único não cobre `parentId` nulo).
- Um pai arquivado é aceite.

### FIN-19 — Categorias arquivadas continuam a aceitar movimentos — **baixo** — plausível (intenção desconhecida)

- `assertCategoryType` (`transactions.service.ts:1392-1410`), a verificação de
  pertença do livro e `recategorize` nunca testam `isArchived`. Contas arquivadas são
  recusadas; categorias arquivadas não.

### FIN-20 — Leituras que crescem com todo o histórico — **baixo/médio** — confirmado (subagente)

- `reports.balances` carrega em memória todos os lançamentos do agregado até ao fim
  do mês (`fin/reports/reports.service.ts:237-252`). Um `groupBy` chegava, como
  `benefit-cards.service.ts:372` já faz.
- O resumo do dashboard corre `monthFlows` sete vezes, cada uma um `findMany`, mais
  seis `groupBy` e leituras repetidas de `householdToday` e `hiddenAccountIds`
  (`dashboard.controller.ts:56-64, 147-158, 169-183`).
- `loadSchedules` lê todas as faturas de contrato e todas as regras com cobranças em
  cada chamada de calendário, dashboard, orçamento e cobranças em falta
  (`fin/recurring/bill-substitution.ts:60-76`; deliberado, segundo o comentário).
- `movements()` dos cartões de benefício não é paginado (`benefit-cards.service.ts:552-627`).

### FIN-21 — Três definições independentes de «despesa do mês» — **médio (manutenção)** — confirmado (subagente)

- Dashboard `monthFlows` (`dashboard.controller.ts:167-226`): por tipo de categoria,
  todos os `kind` exceto `BENEFIT_LOAD`.
- Orçamentos (`fin/budgets/budgets.service.ts:283-306`): `kind` `EXPENSE` ou
  `TRANSFER`, excluindo `PLANNED`.
- Relatórios (`fin/reports/consolidated-report.ts:169-252`): `kind` mais a primeira
  linha de categoria.

Coincidem com as formas de dados de hoje. Já divergem com filtro de conta e
pagamento misto: o dashboard conta a compra inteira, o relatório a sua parte.
Qualquer `kind` novo fará os ecrãs discordarem. **Recomendação:** uma única função
de domínio para «o que conta como despesa/receita do período».

### FIN-22 — Código e esquema mortos — **baixo** — confirmado por pesquisa (subagente)

- `LedgerService.accountBalance` (`fin/ledger/ledger.service.ts:355-369`) não tem chamadores.
- `Transaction.billId` nunca é escrito (origem do FIN-01).
- `Posting.baseAmount`/`baseCurrency` nunca são escritos: `reports.balances.netWorth`
  só soma contas na moeda base.
- Os estados `PLANNED`, `PENDING`, `RECONCILED` e os tipos `ADJUSTMENT`,
  `OPENING_BALANCE` nunca são escritos no âmbito revisto. O ADR-0033 manda corrigir
  um saldo de benefício negativo «com um movimento de ajuste», que não tem endpoint.
- A entrada `tags` de `createExpense` não tem campo no DTO.
- Desde o ADR-0050, toda a maquinaria de contas ocultas é um no-op executado em cada
  pedido, com ramos sem teste (ver FIN-11).

### FIN-23 — `payCardStatementInTx` cancela a despesa bancária sem bloquear a linha — **baixo** — plausível

- **Onde:** `transactions.service.ts:738-742`.
- `cancelInTx` conta com o `FOR UPDATE` do chamador; `cancel`, `correct` e o
  emparelhamento tomam-no, este caminho não. Um cancelamento concorrente termina em
  deadlock ou violação de unicidade em `(transactionId, revision)`: um 500, não corrupção.

### FIN-24 — A moeda da conta de pagamento do cartão é lida e nunca verificada — **baixo** — confirmado (subagente)

- **Onde:** `fin/cards/cards.service.ts:265-272` (`currency: true` não é usado); `create` em `:171-180`.
- Uma conta noutra moeda pode ficar como conta de pagamento por omissão;
  `payCardStatement` recusa depois todos os pagamentos a partir dela.

### FIN-25 — Texto em português fixo fora do catálogo — **baixo** — confirmado (subagente)

- Descrições guardadas: `'Pagamento de fatura — …'` (`transactions.service.ts:748`),
  `'Carregamento — …'` e `'Estorno — …'` (`benefit-cards.service.ts:817, 908`).
- Parâmetros de mensagem: `'O montante'`, `'O valor pago por outro meio'`
  (`benefit-cards.service.ts:188, 837`).
- Título de item de revisão `subiu/desceu` (`recurring.service.ts:891`).
- Motivos de auditoria (`transactions.service.ts:1502`, `cards.service.ts:681`).
- A categoria de sistema dos carregamentos é encontrada pelo nome (`TOP_UP_CATEGORY`,
  `benefit-cards.service.ts:27, 89`): mudar-lhe o nome cria uma segunda.

Parte disto pode estar coberto pela decisão do proprietário de 21/12 sobre nomes por
omissão fora do catálogo; não foi confrontado linha a linha.

### FIN-26 — Validação duplicada e inconsistente — **baixo** — confirmado (subagente)

- A expressão regular de dinheiro `^\d{1,14}(\.\d{1,6})?$` está repetida 18 vezes em
  11 controllers.
- Os orçamentos usam `/^[A-Za-z]{3}$/` em vez de `IsCurrencyCode`
  (`budgets.controller.ts:21`), e `setLimit` salta a verificação de precisão
  (`budgets.service.ts:149-158`).
- O parâmetro `status` da caixa de entrada não é validado (reconhecido num comentário).
- `forPeriod` fixa `31` em vez de `RATE_MAX_AGE_DAYS`
  (`fin/exchange-rates/exchange-rates.service.ts:79`).

### FIN-27 — Pequenas inconsistências — **baixo** — confirmado (subagente)

- `GET bills/:id/settlement` toma `FOR NO KEY UPDATE` na fatura para uma leitura pura
  (`fin/contracts/bill-adjustments.service.ts:13-15`).
- `unlinkPayment` apaga a linha de `bill_payments` sem exigir motivo
  (`fin/contracts/contract-audit.service.ts:176-186`); as ligações de reembolso e os
  ajustes são revogados com motivo e ficam no histórico.
- `createTransactionsBatch` omite `originalAmount`/`originalCurrency`, que
  `createTransaction` escreve (`ledger.service.ts:159-178` contra `:98-99`). Latente.
- `assignMovement` guarda um instantâneo parcial `{cardStatementId: null}` onde os
  outros usam `snapshotOf`.
- `compareBills` ordena o «anterior» por omissão sem desempate por `id` e aceita
  `previousBillId === currentBillId`.
- `update()` dos cartões de benefício faz ler-modificar-escrever das definições fora
  de transação (`benefit-cards.service.ts:522-539`).

### FIN-28 — Documentação e comentários que não correspondem ao código — **baixo** — confirmado (subagente)

- `ledger.service.ts:18-20` diz que a base tem restrições `CHECK` equivalentes aos
  invariantes da aplicação. A base impõe alvo único, valor não nulo e maiúsculas; a
  soma a zero e a pertença ao agregado só existem na aplicação (nenhum trigger em
  nenhuma migration).
- O ADR-0033 aponta para `apps/api/src/calendar/events.ts`; o ficheiro é
  `fin/calendar/events.ts`.
- `recurring.service.ts`: imports a meio do ficheiro (33-37), comentário de
  documentação órfão (580) e um alias sem efeito `const input = rawInput` (373).

---

## 2. Importação

### IMP-R01 — Reler um lote OFX/PDF mostra erros falsos em linhas válidas — **alto** — confirmado por leitura (sessão principal), não executado

- **Onde:** `fin/imports/import-preview.ts:418-456` (`rereadErrors`) e `:323-326`;
  causa em `fin/imports/imports.service.ts:176-177, 265, 277`.
- **O quê.** `getPreview` volta a derivar os erros de linha relendo o ficheiro
  original guardado com o mapeamento guardado. Para OFX/PDF, os bytes guardados são
  o OFX/PDF original (`statement.bytes`), mas o mapeamento guardado é
  `CONVERTED_MAPPING` e o lote fica registado como CSV:

  ```ts
  const input = converted ? { ...raw, content: converted.content, mapping: CONVERTED_MAPPING } : ...   // :177
  mimeDeclared: 'text/csv',     // :265
  format: 'csv',                // :277
  const { records, table, brazil } = readStatement(content, mapping);   // import-preview.ts:448
  return new Map(lines.map((l) => [l.lineNumber, l.errors]));           // :451
  ```

- **Porque está errado.** O texto OFX cru é lido como CSV: `OFXHEADER:100` torna-se
  cabeçalho e cada linha física seguinte torna-se uma linha com data inválida, valor
  em falta e descrição vazia. O mapa é indexado pelo número de linha física do OFX;
  os registos guardados estão numerados 2..N+1 a partir do CSV convertido, e
  colidem. `storedLineErrors` (`import-reading.ts:99-108`) aceita esses erros tal
  como vêm.
- **Cenário.** Carregar o OFX de `import-ofx.itest.ts`: o POST mostra `errors: []`
  nas linhas 001/002. Recarregar por `GET /finance/imports/:id/preview`: as mesmas
  linhas trazem motivos de data/valor inválidos, porque as linhas 2 a 4 do OFX são
  `DATA:OFXSGML`, `VERSION:102`, etc.
- **Atenuantes verificadas.** A função só devolve «nenhum» com hash diferente,
  ficheiro em falta ou `HttpException`. `confirm` não lê estes erros: **sem impacto
  em dinheiro**.
- **Reserva.** Não foi executado. Se o leitor CSV lançar `HttpException` ao ler
  texto OFX (por exemplo por limite ou formato), o defeito fica neutralizado nesse
  caso. Também não se viu como o frontend reage.
- **Porque não tem teste.** Nenhum teste chama `getPreview` num lote OFX/PDF, e a
  maior parte dos testes de integração substitui `storage.get` por um buffer vazio,
  o que desliga este caminho.
- **Recomendação.** Guardar o formato real no lote e reler por `convertStatement`,
  ou guardar os erros de linha na criação (as colunas `refusal`/`refusalReason` já existem).

### IMP-R02 — Um OFX com várias contas ou extratos é fundido numa só conta — **alto** — confirmado (sessão principal)

- **Onde:** `fin/imports/ofx-reader.ts:36, 74-78`; `imports.service.ts:104-114`.

  ```ts
  const TRANSACTION = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/g;
  const blocks = [...text.matchAll(TRANSACTION)].map((m) => m[1] ?? '');
  const currencyRaw = leaf(text, 'CURDEF');     // só o primeiro
  const accountId = leaf(text, 'ACCTID');       // lido, nunca comparado
  ```

- **O quê.** São lidos todos os `STMTTRN` do ficheiro, através de todos os blocos
  `STMTTRNRS`/`CCSTMTTRNRS`. `ACCTID` não é comparado com nada. Só o primeiro
  `CURDEF` é confrontado com a moeda da conta.
- **Cenário.** Um banco exporta conta à ordem e poupança (ou conta e cartão) num só
  OFX. Uma transferência interna de 500 aparece como −500 e +500; ambas são lançadas
  na conta escolhida, com todos os movimentos da outra conta. Se o segundo extrato
  for em USD e o primeiro em EUR, os valores em USD entram como EUR a 1:1, que é
  exatamente o que a regra IMP-015 proíbe para os outros formatos.
- **Recomendação.** Recusar um ficheiro com mais de um bloco de extrato ou com
  `ACCTID`/`CURDEF` distintos, ou obrigar a escolher. Não existe ficheiro de teste
  com vários extratos.

### IMP-R03 — Ficheiros grandes: 5000 inserções sequenciais numa transação de 5 s, e consultas por linha dentro do pedido — **médio** — N+1 confirmado (subagente); timeout plausível

- **Onde:** `imports.service.ts:258-312`, `import-preview.ts:108-212, 328`.
- **Timeout.** `createBatch` faz um `tx.importedRecord.create` por linha (limite de
  5000) dentro de `this.prisma.$transaction(async (tx) => …)` sem opções. Segundo o
  subagente, `PrismaService` não define `transactionOptions`, pelo que vale o
  limite por omissão de 5 s do Prisma; acima disso o carregamento falha com P2028.
- **N+1.** `buildPreview` corre depois 1 a 3 consultas por registo, em sequência,
  mais um `normalized.find` de custo quadrático (`:109`), tudo dentro do pedido HTTP.
  O mecanismo de segundo plano da issue #157 só cobre a confirmação.
- **A paginação é cosmética.** `getPreview` recalcula o lote inteiro para cada
  página: 5000 linhas com `limit=50` são 100 recálculos completos.
- **Sem medição.** O maior teste com base de dados tem 250 linhas
  (`imports-pagination.itest.ts:156`). Não se sabe se 5000 linhas passam os 5 s no
  equipamento de destino.
- **Recomendação.** `createMany` em blocos, uma consulta agrupada para os
  lançamentos próximos, e guardar os veredictos ou baixar o limite para o que está testado.

### IMP-R04 — Bancos que regeneram o FITID em cada descarga anulam a deduplicação — **médio** — plausível (depende do banco)

- **Onde:** `fin/imports/duplicate-rule.ts:120-126`, `import-ledger-guards.ts:178`.
- Uma linha com identificador de confiança só repete cópias com o mesmo
  identificador ou sem nenhum. Mesma data, valor e texto com FITID diferente é
  considerada nova e aceite.
- **Cenário.** Descarregar duas vezes o mesmo mês de um banco cujos FITID são gerados
  por exportação. Os bytes diferem (sem aviso por hash); todas as linhas são aceites
  e o mês fica lançado em duplicado.
- **O que ainda apanha.** A pré-visualização marca as linhas como prováveis
  duplicadas (`import-preview.ts:181-183`). A confirmação não pede declaração, porque
  `recordedNear` exclui movimentos que já têm linha importada.
- **Intenção.** Deliberado (`duplicate-rule.spec.ts:90`). O custo não está documentado.
- **Recomendação.** Quando o conteúdo coincide com uma cópia existente com outro
  identificador, devolver dúvida e exigir `separateMovement`.

### IMP-R05 — Separador decimal errado transforma milhares em decimais, e valores abaixo do cêntimo são lançados — **médio** — confirmado (subagente)

- **Onde:** `fin/imports/csv-parser.ts:421-431, 457-459`.
- Com `decimalSeparator: '.'`, a célula `1.234` (milhares em formato PT/BR, sem
  decimais) é lida como `1.234`. `MAX_DECIMALS` é 6 e o comentário diz que as casas
  além das da moeda são mantidas de propósito.
- **Guards verificados.** `LedgerService.createTransaction` só rejeita zero e
  desequilíbrio; a verificação de precisão por moeda só existe nos caminhos manuais
  (`transactions.service.ts:424`).
- **Cenário.** Um CSV em EUR com `1.234` e separador «.» lança 1,234 € em vez de
  1 234,00 € e deixa um saldo com três casas decimais.
- **Recomendação.** Recusar (ou assinalar) uma linha com mais casas do que a moeda
  da conta: é o sinal mais forte de separador errado.

### IMP-R06 — Formato de data declarado ao contrário importa parte do ficheiro com dia e mês trocados — **médio** — confirmado (subagente)

- **Onde:** `csv-parser.ts:316-337`, `normalizeRows:562`.
- O formato é declarado, nunca adivinhado (bem), mas não há verificação cruzada ao
  nível do ficheiro.
- **Cenário.** Um ficheiro dia/mês declarado como mês/dia. `13/04/2026` é recusada;
  `03/04/2026` é aceite como 4 de março. Confirmar as linhas «importáveis» lança
  datas erradas, e a deduplicação contra o histórico correto também falha.
- **Recomendação.** Se alguma linha falha no formato declarado mas é válida no
  outro, recusar o ficheiro ou emitir um aviso ao nível do ficheiro.
- **Relacionado (baixo).** Não há janela de plausibilidade: `buildDate` aceita
  1900–2999 e o ano de dois dígitos `69` vira 2069.

### IMP-R07 — Linha descartada como duplicada é reportada como «já importada» e o lote fecha — **médio** — confirmado (subagente)

- **Onde:** `imports.service.ts:574-581, 677, 841-848`.
- Três desfechos diferentes partilham o mesmo motivo: o registo já foi importado; a
  cópia de outra linha ocupa o seu lugar; uma reivindicação concorrente ganhou. Só
  `REFUSED` mantém o lote aberto.
- **Cenário.** Duas compras idênticas em exportações sobrepostas. A segunda é saltada
  como «já importada»; voltar a submeter com `separateMovement: true` dá
  `IMPORT_ALREADY_CONFIRMED`, e é preciso carregar o ficheiro de novo. As linhas não
  selecionadas ficam igualmente trancadas.
- **Lacuna conhecida.** `imports-deduplication-exact.spec.ts:110-111` tem dois
  `it.todo` exatamente sobre isto.
- **Recomendação.** Um código de motivo distinto com `duplicateOf`, e manter o lote
  aberto enquanto uma linha selecionada não lançou nada por um motivo que a pessoa
  pode contrariar.

### IMP-R08 — A confirmação em segundo plano é uma promise solta no processo — **médio/baixo** — confirmado (subagente)

- **Onde:** `imports.service.ts:388-466`, `imports.controller.ts:143-149`.
- **(a) Seguimento perdido.** A reauditoria após estornos de benefício importados é
  um `.then` da promise do pedido. Se o processo morrer depois de linhas lançadas,
  nunca corre; `onModuleInit` só muda o estado para `FAILED`.
- **(b) Resultados perdidos.** Um erro que não seja `HttpException` numa linha
  (`:818`) aborta a execução antes de `:825-835`: os motivos de recusa das linhas já
  processadas não são guardados e `confirmationResult` fica nulo. O ADR-0029 cobre o
  dinheiro, não o relatório.
- **(c) Pressuposto de instância única.** `onModuleInit` marca como interrompidos
  todos os lotes `RUNNING` de todos os agregados (`:461`). Só é correto com
  exatamente um processo da API.
- **(d)** Não há drenagem no encerramento.
- **Por verificar.** Se o ADR-0011 obriga este trabalho a passar pelo worker da outbox.

### IMP-R09 — Linhas OFX com exceção perdem os valores e o motivo específico; o «original» guardado é a linha convertida — **médio/baixo** — confirmado (subagente)

- **Onde:** `fin/imports/statement-rows.ts:31-36`, `ofx-reader.ts:81-99`.
- Quando algum campo é mau, `ofxToCsv` apaga a data **e** o valor. Uma linha com
  data inválida não mostra o valor, e `rawData` guarda a linha apagada.
- Os códigos `IMPORT_OFX_DATE_UNREADABLE`/`IMPORT_OFX_AMOUNT_UNREADABLE` só são
  contados; o utilizador vê os motivos genéricos do CSV.
- **Proveniência.** Em OFX/PDF, `rawData` é a linha convertida de quatro colunas:
  `MEMO`, `TRNTYPE` e `CHECKNUM` só sobrevivem no ficheiro guardado. `lineNumber` é a
  linha do CSV convertido, não a posição no ficheiro do banco. É fraco face ao I8.
- `NAME ?? MEMO` (`:90`) descarta `MEMO` sempre que `NAME` existe; bancos que põem um
  nome genérico e o texto real em `MEMO` dão descrições pobres e chaves de
  deduplicação mais grosseiras.

### IMP-R10 — Lacunas do leitor OFX — **baixo** — confirmado (subagente)

Em `ofx-reader.ts`:

- Sem descodificação de entidades: `&amp;` fica literal nas descrições (silencioso).
- `TRNAMT` com vírgula decimal é recusado (`:66`); o OFX permite-o e bancos
  brasileiros emitem-no. A recusa é visível, mas o extrato inteiro vira exceções.
- `DTPOSTED` só aceita 8 ou 14 dígitos (`:52`); `YYYYMMDDHHMM` é recusado.
- A correspondência de etiquetas distingue maiúsculas.
- Um valor na linha a seguir à etiqueta lê-se como vazio.
- `CHARSET`/`ENCODING` do cabeçalho nunca são comparados com a codificação declarada
  pelo cliente: um ficheiro UTF-8 declarado `windows-1252` é descodificado sem erro
  (`import-reading.ts:63`) e guarda texto corrompido.

### IMP-R11 — PDF: expressão regular superlinear e leitura de terceiros sem limite no ciclo de eventos — **baixo** — plausível

- **Onde:** `statement-rows.ts:51, 74-84`.
- `/^(\d{4}-\d{2}-\d{2})\s+(.+?)\s+([+-]?\d+\.\d{2})$/` tem `\s+ (.+?) \s+`
  sobrepostos em espaços: uma linha com data, milhares de espaços e um fim que não é
  valor recua de forma aproximadamente cúbica.
- `unpdf.extractText` corre sobre bytes não confiáveis, sem limite de tempo nem de
  páginas, no processo da API.
- **Exposição.** Só um membro autenticado do agregado; entrada limitada a cerca de
  750 KB. Não se verificou se o `unpdf` colapsa sequências de espaços.
- **Nota de produto.** Qualquer linha que não seja `data-ISO texto valor.dd` recusa
  o ficheiro inteiro: nenhum PDF bancário real (cabeçalhos, números de página,
  saldos, datas dd/mm, vírgula decimal) é importável. O `current-state` devia dizer
  que o suporte a PDF se limita a esse formato sintético.

### IMP-R12 — A imutabilidade do I8 na importação é só convenção; as cascatas podem apagar proveniência — **baixo/médio** — confirmado por ausência (subagente)

- **Onde:** `apps/api/prisma/migrations/20260808161251_init/migration.sql:881, 974`;
  `20260808161500_financial_invariants` não diz nada sobre importação.
- Nenhum trigger ou restrição impede `UPDATE` de `rawData`, `parsed*` ou
  `lineNumber`. O código de hoje só atualiza `isImported`, `refusal` e
  `refusalReason` (os cinco pontos de escrita foram verificados pelo subagente).
- `imported_records.batchId` é `ON DELETE CASCADE`, `transactions.importedRecordId` é
  `ON DELETE SET NULL` e `imported_record_links` propaga em cascata. Apagar um lote
  retiraria em silêncio a proveniência e a memória de deduplicação dos movimentos
  lançados. Nenhum caminho de código apaga lotes hoje.
- **Recomendação.** Um trigger como os que protegem os lançamentos, e `RESTRICT` na
  chave estrangeira do lote.

### IMP-R13 — Esquema morto e documentação desalinhada — **baixo** — confirmado (subagente)

- `ImportedRecord.fingerprint` é calculado duas vezes (`csv-parser.ts:612`,
  `imports.service.ts:303`), guardado e indexado, e nunca lido para decidir nada.
  O comentário em `imports.service.ts:236-237` («the per-record fingerprints still
  protect against duplicate transactions») já não é verdade.
- `isDuplicate`, `duplicateOfId` e `ImportBatch.errorMessage` nunca são escritos.
- O comentário do esquema sobre `externalId` («decide a deduplicação sozinho»)
  contradiz `duplicate-rule.ts`.
- `docs/operations/01-current-state.md:95` ainda lista a «impressão digital» como
  sinal de deduplicação.
- O ADR-0029 afirma `batch.importedRecords ≡ transações criadas pelo lote`, mas
  `countLine` também incrementa nas ligações (`import-linking.ts:153`), que não criam nenhuma.
- `columnMapping` também transporta `filename` e `fileHash`.
- `adapter` é texto livre do cliente (`imports.controller.ts:48`) guardado como se
  fosse o adaptador usado.

### IMP-R14 — Pormenores da contabilização da confirmação — **baixo** — confirmado (subagente)

- `selections` não tem `@ArrayMaxSize` (`imports.controller.ts:74-78`).
- Um `recordId` repetido no mesmo pedido dá `imported: 1, skipped: 1` e guarda
  `refusal: 'SKIPPED'` numa linha que foi importada (`imports.service.ts:825-835`).
- O evento `import.confirmed` com `changedFields: ['status']` é escrito mesmo quando
  o estado fica `PREVIEWED` (`:849`).
- A atualização final e a inserção de auditoria não estão na mesma transação.

### IMP-R15 — Filtro de agregado por via indireta — **baixo** — confirmado (subagente)

`ImportedRecord` não tem `householdId`. Estas consultas dependem de uma leitura
anterior do pai filtrada por agregado:

- `importedRecord.findMany({ where: { batchId } })` (`imports.service.ts:549`,
  `import-preview.ts:75, 305`);
- `importBatch.update({ where: { id } })` (`:324, 845`, `import-ledger-guards.ts:28`);
- `cardStatement.findMany({ where: { cardId } })` (`transfer-pairing.service.ts:218`);
- `transactionRevision.*({ where: { transactionId } })` (`:490, 498`).

Nenhuma é explorável como está escrita; é um desvio à letra do I1 e frágil perante
refatorações. Os identificadores recebidos nas seleções são todos verificados por
agregado a jusante.

### IMP-R16 — Comentários desatualizados, parâmetros sem uso e janelas duplicadas — **baixo** — confirmado (subagente)

- Blocos JSDoc órfãos: `import-reading.ts:71`, `import-linking.ts:31`,
  `import-ledger-guards.ts:15-19` e `:187`.
- `imports.service.ts:871-874` documenta `acceptsLine` com a descrição de `countLine`.
- `fileRule` é passado a `linkRecord` e `importCardPayment` e nunca usado.
- `recordedSince` e `recordedNear` são quase duplicados.
- Os ±3 dias estão escritos como `3 * 86_400_000` em três ficheiros, ao lado de
  `around()` (±5) e de um `5` solto em `assignLinkCandidates(bankSide, 5)`. O
  ADR-0030 documenta três janelas; o código tem mais pontos de uso do que isso.
- `transfer-pairing.service.ts:313` fixa `5 * DAY_MS` em vez de `CROSS_CURRENCY_WINDOW_DAYS`.
- `confirm()` é um método de cerca de 350 linhas com um closure de cerca de 160.

### IMP-R17 — Todas as pré-visualizações ficam guardadas para sempre — **baixo** — confirmado (subagente), em parte intencional

- `createBatch` guarda o ficheiro e até 5000 linhas por carregamento (`:255-311`); o
  comentário de cabeçalho diz que é intencional.
- Não há reutilização por sha256 nem expiração de lotes nunca confirmados.
  Pré-visualizar o mesmo ficheiro dez vezes dá dez ficheiros e 50 000 linhas.
- Uma falha depois da transação (por exemplo em `buildPreview`) deixa um lote
  `PARSED` que a API nunca devolveu ao cliente.

### IMP-R18 — Transferências: N+1 e análise sem limite; linhas ligadas depois do emparelhamento não são devolvidas — **baixo** — confirmado / plausível

- **Confirmado (subagente).** `candidates()` chama `cardPaymentOptions` por candidato
  (2 consultas cada, `transfer-pairing.service.ts:184-190`).
  `findTransferCandidates` é débitos × créditos com aritmética decimal sobre até
  6000 itens. `from`/`to` não têm intervalo máximo.
- **Plausível.** `unpair` só repõe os registos fotografados no emparelhamento
  (`:520-521`). Uma linha de extrato ligada à transferência depois do emparelhamento
  fica presa à transferência cancelada.

---

## 3. Qualidade dos testes

A suite **não foi executada**. Os achados vêm da leitura dos testes, por amostragem.

### Finanças

- **FIN-T01 — `apps/api/src/shared/ledger.spec.ts:13-73`** (confirmado, sessão
  principal). Os cinco testes de «partida dobrada» exercitam uma função `isBalanced`
  definida dentro do próprio spec, não `LedgerService.assertBalanced`. Não conseguem
  falhar se o produto se partir. A cobertura real é
  `test/integration/ledger-safety-net.itest.ts`, que só cobre um desequilíbrio de
  duas linhas numa moeda. Sem cobertura: desequilíbrio numa moeda de um lançamento
  com várias moedas, menos de duas linhas, linha a zero, conta e categoria ambas preenchidas.
- **FIN-T02 — `fin/transactions/recategorize.spec.ts`.** Mock de Prisma feito à mão;
  o caso «outro agregado» devolve nulo por causa de uma flag do teste
  (`householdOk: false`), não por causa do `where`. Não foi encontrado teste de
  integração para `recategorize`. `idempotency.spec.ts`, `accounts.service.spec.ts`
  (22 `vi.fn`) e `recurring-update.spec.ts` seguem o mesmo estilo.
- **FIN-T03 — `transaction-correction.itest.ts`.** Sem caso de despesa ligada a
  fatura ou a cobrança (FIN-01).
- **FIN-T04 — `household-today.itest.ts:139-147`.** Só afirma que a data de
  vencimento é listada, nunca o estado nem o «hoje» do calendário: o FIN-08 passa.
- **FIN-T05 — `ledger-safety-net.itest.ts`, último teste.**
  `expect(JSON.stringify(report)).toContain('95.000000')` aceita a cadeia em qualquer
  sítio; devia afirmar o campo de saldo da conta.
- **FIN-T06 — pares do Standard §3.3 em falta.** Reembolso em cartão contra
  cancelamento da compra (FIN-07), parcelamento repetido (FIN-02), resolver/adiar
  contra item resolvido (FIN-06), ligação de carregamento contra cancelamento (FIN-05).
- **FIN-T07 — `idempotency-concurrent.itest.ts`.** Os testes continuam intitulados
  «RED: …» embora sejam regressões verdes.

### Importação

- **IMP-T01.** Nenhum teste relê um lote OFX/PDF por `getPreview` (esconde o
  IMP-R01). A maior parte dos testes de integração substitui `storage.get` por um
  buffer vazio (por exemplo `import-background-confirmation.itest.ts:13-19`).
- **IMP-T02.** Os ficheiros OFX de teste são um único extrato sintético. Em falta:
  vários `STMTRS`, `CCSTMTRS`, entidades, cabeçalho de codificação contra a
  declarada, valores com vírgula de ponta a ponta, FITID por descarga.
- **IMP-T03.** Specs com mock que reimplementam a cláusula `WHERE` dentro do mock e
  depois a afirmam: `imports-link.spec.ts:45-53`,
  `transfer-pairing.service.spec.ts:84-89`, `imports-confirm-background.spec.ts:56`.
  Provam o mock. Pelos títulos, os `transfer-*.itest.ts` cobrem isolamento em
  `unpair` e na listagem, não em `pair`.
- **IMP-T04.** Asserções que não falham ou aceitam qualquer erro:
  - `import-atomic-confirmation.itest.ts:168, 233`: `expect(error).toBeDefined()`
    sobre uma variável iniciada a `null`;
  - `import-household-isolation.itest.ts:64`: `toBeTruthy`;
  - `rejects.toThrow()` sem tipo em verificações de isolamento
    (`import-background-confirmation.itest.ts:103-104`,
    `import-line-refusal.itest.ts:117`, `imports-link.spec.ts:102`): um `TypeError` passava.
- **IMP-T05.** `imports-deduplication-exact.spec.ts:99-111` diz «integration level»
  mas chama a regra pura, e deixa dois `it.todo` sobre o comportamento do IMP-R07.
- **IMP-T06.** Nada exercita os limites documentados contra uma base real (5000
  linhas, 20 000 linhas físicas), nem os cenários de separador e formato de data
  errados (IMP-R05, IMP-R06).
- **IMP-T07.** Faltam negativos de isolamento para `paymentFromAccountId`,
  `statementId` e `reversalOfTransactionId` de outro agregado em `confirm`.
- **IMP-T08.** Os testes de integração de importação chamam o serviço diretamente:
  a validação de `CreateImportDto`/`SelectionDto` e o caminho 202 só têm specs com mock.

### O que está bem

- `scripts/smoke-test-isolation.mjs` (1018 linhas, rota a rota) e suites como
  `settlement-races` (8 rondas, operação contra o que a invalida, invariante lido de
  forma independente) têm a forma certa. Não se verificou se o smoke corre em CI.
- Os testes de integração de importação cobrem o isolamento de forma real.

---

## 4. Estrutura e arquitetura

### Bem feito

- Um único caminho de escrita no livro, com verificação de pertença, equilíbrio e
  conta arquivada.
- Nenhuma aritmética com `number` sobre dinheiro no âmbito (a pesquisa por `Number(`,
  `parseFloat` e `toNumber` só encontrou datas e paginação). Conforme ao ADR-0013.
- Sem `any`, sem `forwardRef`, sem erros engolidos; cursores validados contra o
  agregado; guarda contra injeção de fórmulas no CSV exportado; cancelar em vez de
  apagar, com revisões.
- Importação CSV bem estratificada: `csv-parser`, `duplicate-rule`, `reconciliation`
  e `line-accounting` puros; guardas de base de dados isoladas em `import-ledger-guards`.
- Leitor de valores estrito, que nunca descarta caracteres; recusa de UTF-16, NUL e
  U+FFFD; chave de armazenamento nunca derivada do nome do ficheiro; tipo detetado
  pelo conteúdo (I10); atomicidade por linha conforme ao ADR-0029.

### Fraco

- **As camadas existem só como «controller + service + ficheiros de funções puras».**
  Três serviços vivem dentro de ficheiros de controller: `DashboardService`,
  `CategoriesService` e `InboxService` (569 linhas). Há regras de negócio em
  controllers em `exchange-rates.controller.ts:38-44` e `recurring.controller.ts:90-99`.
- **`transactions.service.ts` (1693 linhas) é o centro de tudo.** `cancelInTx`
  conhece reembolsos, faturas, cobranças, alertas, parcelas e cartões por funções
  importadas. Cada novo tipo de ligação tem de se lembrar de se registar ali; o
  FIN-01 e o FIN-05 são exatamente essa falha. Uma lista registada de «ao cancelar»
  resolvia a classe inteira.
- **A repetição idempotente está implementada quatro vezes** com regras de
  comparação diferentes: `findIdempotentTransaction`, reembolso de cartão, pagamento
  de cartão e `writeOnce` dos benefícios.
- **Os eventos de auditoria são escritos por 50 chamadas `tx.auditEvent.create` em
  linha**, com a mesma forma. Um helper resolvia o FIN-16 de uma vez.
- **OFX e PDF são um desvio.** São serializados para um CSV sintético e reenviados
  pela deteção de delimitador e de formatos bancários (`readStatement` lê o conteúdo
  até cinco vezes). Esse desvio é a origem do IMP-R01, IMP-R09 e IMP-R12. Uma única
  interface `StatementReader → { rows, mapping, currency, notes }`, com o formato
  guardado no lote, eliminava-o e dava sentido real a `adapter`.
- **A deteção de banco está espalhada** por `readStatement`, `createBatch` e
  `brazil-banks.ts` (que lê colunas por posição). Um banco novo obriga a editar três ficheiros.
- **A deduplicação assenta toda em bloqueios** (advisory lock mais bloqueio da linha
  da conta), sem unicidade na base. Foi seguida como correta em `READ COMMITTED`, e
  só continua correta enquanto todos os escritores de linhas importadas tomarem
  `lockImportQueues`.
- **Acesso entre módulos.** Finanças lê `household` e escreve `auditEvent` (tabelas
  do núcleo) diretamente. Provavelmente aceite como tabelas de plataforma, mas não
  está escrito em nenhum documento lido. Fica para o dia 4.

---

## 5. Contestação de ADR

Escolhas cobertas por ADR não foram contadas como defeitos. Estas são propostas de
revisão, para decisão do proprietário.

- **ADR-0027 (ordem de bloqueios).** Afirma uma ordem única mas omite o bloqueio do
  cartão do ADR-0021 e os bloqueios de linha das contas; o Standard §3.3 pede uma
  ordem escrita. Sugestão de lista única para finanças: regras (advisory) → contrato
  → regra → cartão (advisory) → transações por id → contas → faturas.
- **ADR-0050 (visibilidade global).** Manter os helpers de visibilidade «como ponto
  único de decisão» deixa uma dúzia de chamadas sem efeito por pedido e ramos sem
  teste, um deles já errado (FIN-11). Ou se retiram os pontos de chamada, ou se
  mantém um teste que inverta a política.
- **ADR-0019 §4 («categoria atual») com o I8.** Combinado com a recategorização no
  sítio, os meses fechados são mutáveis. Merece decisão explícita em vez de
  consequência implícita.
- **ADR-0029.** O invariante escrito é falso tal como está (as ligações também
  contam, IMP-R13), e as «Negativas» omitem que uma falha não HTTP descarta os
  resultados por linha (IMP-R08b). A decisão em si é sólida; o texto precisa de emenda.
- **ADR-0030.** Documenta três janelas, mas a confirmação acrescenta um quarto
  comportamento (±3 dias com declaração, excluindo movimentos que já têm linha). Essa
  exclusão é o que torna o IMP-R04 possível.
- **Regra do identificador (sem ADR).** «Identificador diferente ⇒ movimento
  diferente» é uma decisão estrutural de deduplicação que só vive num comentário e
  num spec. Merece ADR.
- **Importação de PDF (issue #282).** O formato sintético fixo torna-a inutilizável
  com extratos reais. Ou se descreve o âmbito com honestidade no `current-state`, ou
  se retira até existir um formato real.
- **ADR-0013.** Sem objeção; o código cumpre-o.

---

## 6. O que foi lido e o que não foi

### Lido por inteiro

- **Finanças:** `apps/api/src/shared/` (`money`, `money-input`, `dates`, `today`,
  `household-today`, `idempotent-write`, `cursor-page`, `transfer-legs`,
  `validation`); livro; transações (serviço, controller, instantâneo); cartões
  (serviço, `statement-math`); contas; reembolsos; relatórios (serviço,
  `consolidated-report`, `balances`); câmbios; recorrências (serviço, controller e
  funções de apoio); serviço de faturas; `bill-settlement`, `allocations`,
  `bill-adjustments.service`, `debit-alerts`; orçamentos; dashboard; categorias;
  serviço dos cartões de benefício; migrations `financial_invariants` e `bill_payments`.
- **Importação:** todos os ficheiros de `fin/imports/` exceto specs; `fin/transfers/`
  (serviço, funções puras, controller); modelos de importação no esquema; migrations
  `imported_record_links`, `import_line_refusal`, `statement_original_encoding`,
  `transfer_pairs`, `import_confirmation_state`.

### Lido em parte

- `inbox.controller.ts` (cerca de 70 %), `calendar.service.ts` (só `events` e
  escritas manuais), `contract-audit.service.ts` (linhas 100-235),
  `contracts.service.ts` (318-415), `categorization.service.ts`,
  `document-inbox.service.ts` (um método).
- `finance.prisma` por pesquisa de `unique`, índices, decimais e `onDelete`; as
  restantes migrations só por pesquisa de `CHECK` e `TRIGGER`.
- Testes: por título ou excerto na grande maioria.

### Não lido

- **Finanças:** `three-level-audit.ts`, `contract-terms.ts`, `lock-in.ts`,
  `consumption-series.ts`, `benefit-expiry.ts`, `benefit-top-up-matching.ts`,
  `divergence-context.ts`, `subject-scope.ts`, `refund-reads.ts`, `annual-report.ts`,
  `export-csv.ts` (além dos helpers de escape), `calendar/events.ts`,
  `occurrences.ts`, **investimentos**, fornecedores, `qr-fiscal.ts`, a maior parte
  dos DTO dos controllers, a maior parte dos specs e dos testes de integração.
- **Importação:** `csv-parser.spec.ts`, `statement-reader.spec.ts`, specs dos bancos,
  o corpo da maioria dos `import-*.itest.ts`, `transfers.module.ts`, o interior de
  `platform/storage` e `platform/jobs`.
- **ADR não lidos por nenhum subagente:** 0010, 0012, 0015, 0017, 0023, 0024, 0036,
  0039, 0047. O 0011, 0032 e 0049 só de passagem.
- `docs/operations/01-current-state.md` só foi consultado por pesquisa.

### Não verificado

- O comportamento em execução de qualquer achado (nada foi executado).
- Se escritas por MCP ou token de API chegam aos serviços de finanças (FIN-16).
- A intenção do proprietário para categorias arquivadas (FIN-19) e alertas de
  validade resolvidos (FIN-17).
- O efeito de ponta a ponta de faturas duplicadas em `assignBills` (FIN-14).
- Se há linhas antigas com `transactions.billId` preenchido (FIN-01).
- As janelas temporais do FIN-07 e do FIN-23 sob carga real.
- O comportamento do `unpdf` com espaços (IMP-R11) e o comportamento real dos FITID
  dos bancos usados (IMP-R04).
- Se os 5000 registos passam o limite de 5 s (IMP-R03).
- Como o frontend trata os `errors` da pré-visualização relida e as linhas prováveis
  duplicadas (dia 3).
- Se o ADR-0011 ou o ADR-0032 impõem algo que a confirmação em segundo plano ou a
  ordem de bloqueios do emparelhamento violem.
- Se o smoke de isolamento corre em CI (dia 4).
