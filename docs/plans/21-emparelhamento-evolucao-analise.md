# Emparelhamento de transferências — análise das evoluções pós-UI-019

**Estado:** análise. **Sem implementação.** Nada deste documento está em produção.
**Data:** 22/12/2026.
**Origem:** issue [#112](https://github.com/guiazca/home-erp/issues/112), seguimento do defeito UI-019 (decisão D11, opção (a), aceite pelo proprietário).
**Decisão estrutural proposta:** [ADR-0049](../decisions/ADR-0049-desemparelhamento-reversivel-e-proveniencia.md) (Proposto, não aceite).

> **Limitação residual aceite pelo proprietário:** emparelhar continua irreversível
> dentro da aplicação. A confirmação apenas avisa antes. Este documento não a contorna:
> as opções de reversão descritas são propostas para decisão futura, não estão implementadas
> e não mudam o comportamento atual.

---

## 0. Resumo

| # | Evolução | Estado atual (resumo) | Impacto nos invariantes | Risco | Opção recomendada |
| --- | --- | --- | --- | --- | --- |
| 1 | Desemparelhamento reversível | Não existe. Emparelhar cancela os dois originais e cria uma transferência. Cancelar a transferência não repõe os originais. | I8 (evento de correção), I1/I2 (dados de cartão e reembolsos), concorrência | Alto: efeitos colaterais do cancelamento (fatura, reembolsos, cobranças, alertas) não são revertidos por simples edição | Introduzir um registo explícito de pares e um evento compensatório. Primeira fase só para pares bancários simples. |
| 2 | Recuperação integral dos originais | A revisão guarda só `status`, `description` e `postings`. Faltam data, tipo, notas, etiquetas, ligações a cartão, parcela, cobrança prevista, responsável e proveniência. | I8 (estado anterior completo), I5 (dados de teste) | Alto: recuperação parcial apresentada como completa | Passar a guardar o estado completo nas revisões a partir da alteração. Sem migração. Reativação só com esse snapshot. |
| 3 | Validação cambial na API | Regras de propostas (±10% da taxa de relatório, ≤5 dias) só em `candidates()`. `pair()` aceita qualquer par de moedas diferentes na janela de 5 dias. | I9 (dados não escritos por IA), coerência de taxas | Médio: grava uma taxa implícita manual sem verificação | Manter as regras atuais, como pedido. Registar a lacuna e decidir separadamente se a taxa implícita deve ser gravada. |
| 4 | Comissões bancárias | Tarifa só existe em `createTransfer`. O emparelhamento não tem campo de tarifa. Em câmbio, a comissão fica dentro da taxa implícita. | Coerência com ADR-0024 (D15: tarifa é despesa) | Alto: despesas subestimadas em pares multimoeda; em mesma moeda, débito com tarifa não emparelha | Permitir tarifa opcional no `pair` (contrato da API, precisa de aprovação). Sugestão de tarifa só como proposta, nunca automática. |
| 5 | Histórico e proveniência | Ligação original→transferência só existe no texto do motivo e na ligação de linhas importadas. Auditoria regista `changedFields: ['kind']`. | I6 (sem dados sensíveis em auditoria), I8 | Médio: reconstrução por texto é frágil | Tabela de pares com identificadores estruturados (base da opção 1). |

**Ordem sugerida, se o proprietário quiser avançar:** 2 → 5 → 1 → 4 → 3. A opção 2 não exige migração e reduz o risco imediato; a 5 é pré-requisito da 1.

---

## 1. Desemparelhamento reversível

### 1.1 Estado atual

- Emparelhar é `TransferPairingService.pair()` em
  [apps/api/src/transfers/transfer-pairing.service.ts](../../apps/api/src/transfers/transfer-pairing.service.ts)
  (linha 233). Numa só transação de base de dados:
  - bloqueia os dois originais (`FOR UPDATE`, por ordem de id);
  - cancela os dois com `TransactionsService.cancelInTx()`
    ([apps/api/src/transactions/transactions.service.ts](../../apps/api/src/transactions/transactions.service.ts), linha 1248);
  - cria uma transferência com `createTransferInTx()` (linha 454), ou um pagamento de fatura com `payCardStatementInTx()` se o crédito for num cartão;
  - move as linhas importadas para a transferência com `carryImportedLines()` ([apps/api/src/imports/imported-lines.ts](../../apps/api/src/imports/imported-lines.ts));
  - grava um evento de auditoria `transfer.paired` (linha 368).
- Não há caminho de desemparelhamento. [apps/api/src/transfers/transfers.controller.ts](../../apps/api/src/transfers/transfers.controller.ts) expõe só `GET /transfers/candidates` e `POST /transfers/pair`.
- Anular a transferência por `DELETE /transactions/:id` ([transactions.controller.ts](../../apps/api/src/transactions/transactions.controller.ts), linha 292) cancela-a, mas **não repõe os originais**, que continuam `CANCELLED`.
- A confirmação de UI-019 está em [apps/web/src/pages/TransferPairingPage.tsx](../../apps/web/src/pages/TransferPairingPage.tsx) (`PairingConfirm`, linha 169). Avisa antes; não altera o comportamento.

### 1.2 Impacto nos invariantes

- **I8 (imutabilidade financeira).** Hoje o emparelhamento cumpre a letra de I8: cancela com revisão (`transactionRevision`), motivo e auditoria, sem apagar. Um desemparelhamento que reponha os originais seria um **novo evento** (estado `CANCELLED` → `CLEARED`, com ligação ao evento anterior, motivo e autor). Não pode ser uma edição de `status`.
- **I1/I2.** Qualquer caminho de reversão tem de filtrar por `householdId` e cumprir a visibilidade por titular ([ADR-0046](../decisions/ADR-0046-visibilidade-contas-cartoes-por-titular.md)). Testes negativos de isolamento são obrigatórios.
- **Concorrência.** A reversão tem de seguir a ordem de bloqueios já usada (ver [ADR-0027](../decisions/ADR-0027-recurring-lock-order.md) e [ADR-0032](../decisions/ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md)).

### 1.3 Riscos

O cancelamento feito por `cancelInTx()` tem **efeitos colaterais além do estado**, que uma reversão teria de inverter:

- muda a parcela para `CANCELLED` se houver `installmentId` (linha ~1296);
- fecha alertas de débito (`closeDebitAlerts`, linha 1302);
- liberta a cobrança prevista (`releaseCharge`, linha 1303);
- revoga ajustes de faturas (`revokeStaleAdjustments`);
- para reembolsos, `releaseLinksForCancellation()` ([apps/api/src/refunds/refund-guards.ts](../../apps/api/src/refunds/refund-guards.ts)) marca as ligações com `unlinkedAt`. Não há forma de as repor sem criar ligações novas.
- em pagamentos de fatura, `payCardStatementInTx()` reduz a dívida do cartão. Desfazer exige reverter esse efeito na fatura correta, o que não está modelado.

Se a reversão repuser os originais sem desfazer a transferência no mesmo passo, há **dupla contagem**. Se desfizer a transferência sem repor os originais, é a situação atual.

### 1.4 Opção recomendada

1. **Registo de pares** (tabela nova, ver secção 5): liga `debit`, `credit`, `transfer` e autor. É a fonte de verdade para a reversão.
2. **Desemparelhar como evento compensatório, numa só transação:** cancela a transferência (com revisão), repõe os originais por um evento novo que referencia o par, e marca o par como revertido. Nunca edita `status` para trás.
3. **Primeira fase restrita:** só pares bancários simples (contas correntes, sem fatura, sem reembolsos ligados, sem parcela, sem cobrança prevista). Os restantes ficam recusados com mensagem explícita, até haver desenho próprio.
4. Recuperar os originais exige o snapshot completo (secção 2).

**Alternativas recusadas:**

- *Editar `status` de volta para `CLEARED`.* Viola I8: apaga o rasto da anulação.
- *Reverter apenas no ecrã.* Mostraria um estado que não existe nos dados.
- *Desemparelhar todos os casos desde já.* Exige desenho para cartão, reembolsos e parcelas; risco alto para uma pessoa só manter.

**Decisão estrutural:** sim. Propõe-se [ADR-0049](../decisions/ADR-0049-desemparelhamento-reversivel-e-proveniencia.md).

---

## 2. Recuperação integral dos movimentos originais

### 2.1 Estado atual

- `cancelInTx()` cria uma `TransactionRevision` com `previousState` (linhas 1268–1290 de `transactions.service.ts`). O conteúdo é só:
  - `status`, `description`;
  - `postings`: `accountId`, `categoryId`, `amount`, `currency`.
- **Não ficam guardados:** `date`, `bookedDate`, `kind`, `notes`, `merchantId`, `tags`, `cardStatementId`, `installmentId`, `expectedChargeId`, `billId`, `responsiblePersonId`, `provenance`, `reversalOfId`, `benefitValidUntil`, nem os campos de valor original de compra em moeda estrangeira. Ver o modelo `Transaction` em [apps/api/prisma/schema.prisma](../../apps/api/prisma/schema.prisma) (linha 599).
- Para movimentos importados, a linha original fica preservada em `ImportedRecord.rawData` (D16, [ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md)). Essa é a única fonte completa para esses casos. Movimentos criados à mão não têm fonte equivalente.
- O issue #112 indica que reimportar cria movimentos novos e não repõe os originais. Não reproduzi isto nesta análise; deve ser confirmado com um teste de integração antes de qualquer decisão.

### 2.2 Impacto nos invariantes

- **I8.** Recuperar é um evento novo com referência ao snapshot. A reconstrução histórica pedida por I8 ("permitir reconstrução histórica") **não é possível hoje** para estes campos. Isto é uma lacuna existente, não só do emparelhamento: qualquer anulação a perde.
- **I5.** Testes de recuperação usam dados sintéticos apenas.

### 2.3 Riscos

- Recuperação parcial apresentada como completa (o pior caso, pelo D11 de UI-019).
- Movimentos antigos, anulados antes de qualquer mudança, ficam sem snapshot completo. Para estes, só a fonte importada permite recuperar, e só parcialmente.
- Reativar um movimento cuja fatura, cobrança ou etiqueta mudou entretanto pode criar incoerência.

### 2.4 Opção recomendada

1. **A partir de já (sem migração):** alterar `cancelInTx()` para guardar em `previousState` o estado **completo** dos campos acima, mais as ligações (`importedRecordId`, linhas de importação, ligações de reembolso). `previousState` é `Json`, por isso não há mudança de esquema.
2. **Marcar revisões antigas** como "snapshot parcial" quando a recuperação as use, em vez de as tratar como completas. Em UI e API, a recuperação indica se é integral ou parcial.
3. **Reativação** só usa snapshots completos. Para os antigos, a reativação de movimentos importados usa `rawData` e fica marcada como reconstrução.
4. Antes de alterar `cancelInTx()`, escrever o teste que mostra a perda: um movimento com todos os campos preenchidos, anulado, cujo snapshot não os contém. Só depois se altera o código (AGENTS.md: bugs críticos recebem teste de regressão antes da correção).

---

## 3. Validação cambial na API

### 3.1 Estado atual

- Em `candidates()` (`transfer-pairing.service.ts`, linha 137), a proposta cumpre as regras de [transfer-pairing.ts](../../apps/api/src/transfers/transfer-pairing.ts): ≤5 dias, taxa de relatório registada (`pickRate`, [rate-policy.ts](../../apps/api/src/exchange-rates/rate-policy.ts)) e desvio de até ±10% (`CROSS_CURRENCY_TOLERANCE`).
- Em `pair()` (linhas 278–283), o ramo de câmbio só verifica: sinal dos montantes, contas diferentes e diferença de datas ≤5 dias. **Não verifica** a taxa de relatório nem a tolerância. Um comentário no código diz que é deliberado ("a taxa de relatório não é exigida aqui").
- Ao confirmar, a taxa implícita `c / d` é gravada: `createTransferInTx()` faz `upsert` de uma linha `ExchangeRate` com `source: 'MANUAL'` e `rateDate` = data da transferência ([transactions.service.ts](../../apps/api/src/transactions/transactions.service.ts), linhas 496–524). Esta tabela é diferente de `ReportingRate`, que é a que os relatórios usam (`forPeriod`). Portanto, **não altera relatórios**, mas cria uma taxa "de mercado" com um valor que pode incluir comissões (ver opção 4).
- O texto de nota cambial (`TRANSFER_CROSS_CURRENCY_NOTE`) diz que o câmbio só é proposto com taxa registada, "nunca inventada". Isto é verdade para propostas, não para confirmações.

### 3.2 Impacto nos invariantes

- Não há violação de invariante de segurança. Há uma inconsistência entre a regra mostrada ao utilizador e a regra aplicada na confirmação.
- I9 não se aplica diretamente (sem IA), mas a taxa implícita é um dado derivado de escolha humana. Deve ficar identificada como tal.

### 3.3 Riscos

- Um par com taxa errada grava uma `ExchangeRate` `MANUAL` com essa taxa. Futuros consumidores dessa tabela herdariam o erro.
- Isto contradiz o pedido do proprietário de que o emparelhamento multimoeda mantenha as regras atuais; **a alteração não é pedida**.

### 3.4 Opção recomendada

- **Manter as regras atuais**, como o issue pede.
- **Registar a lacuna** neste documento e no catálogo de defeitos.
- **Decisão separada (pergunta 3, secção 7):** deixar de gravar a `ExchangeRate` na confirmação, ou gravá-la marcada como "implícita pelo par". A primeira é a mais segura.
- Não adicionar validação de tolerância na API sem decisão, porque isso mudaria o comportamento atual.

---

## 4. Tratamento de comissões bancárias

### 4.1 Estado atual

- A tarifa é suportada em `createTransfer()`: campos `feeAmount` e `feeCategoryId`, exigidos juntos, com categoria de despesa ([transactions.service.ts](../../apps/api/src/transactions/transactions.service.ts), linhas 463–468 e 586–593). [ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md) (D15) decide que a tarifa é despesa da sua categoria.
- `PairDto` ([transfers.controller.ts](../../apps/api/src/transfers/transfers.controller.ts)) **não tem campos de tarifa**. O emparelhamento não cria despesa de tarifa.
- **Mesma moeda:** `isPairable()` exige montantes iguais (`d.abs().equals(c)`). Um débito que inclua a tarifa não emparelha com o crédito. Resultado: o débito fica como despesa do valor total e o crédito como receita, ou seja, uma despesa e uma receita fantasma da mesma transferência, sem a tarifa separada.
- **Moedas diferentes:** a taxa efetiva `c / d` "já inclui eventuais comissões" (comentário em `pair()`). A comissão fica **escondida na taxa**, não aparece como despesa de tarifa. Isto **contradiz D15 de ADR-0024** para pares multimoeda.

### 4.2 Impacto nos invariantes

- Não é um invariante de segurança. É uma regra de negócio já decidida (ADR-0024, D15) que o emparelhamento não cumpre em câmbio.
- Alterar o contrato `POST /transfers/pair` (novos campos) é **alteração de contrato da API**, que exige aprovação explícita (AGENTS.md).

### 4.3 Riscos

- Totais de despesas (dashboard, relatórios mensais e anuais, orçamentos) subestimados em pares multimoeda.
- Sugestões automáticas de "esta linha é tarifa" podem ser erradas. Não podem escrever em dados (I9).

### 4.4 Opção recomendada

1. **Contrato:** `PairDto` aceita `feeAmount` e `feeCategoryId` opcionais, com as mesmas regras de `createTransfer`. Em mesma moeda, o débito tem de ser igual à soma do capital mais a tarifa. Em câmbio, a tarifa é separada da taxa efetiva, que passa a ser `(montante de crédito) / (capital)`.
2. **Sugestão:** a UI pode propor uma tarifa quando há um débito pequeno no mesmo dia ou no seguinte, na mesma conta. Só proposta, nunca gravada sem confirmação humana.
3. **Pré-requisito:** aprovação do proprietário para a mudança de contrato, e teste de isolamento para o novo campo.

**Alternativa recusada:** ignorar a tarifa e deixá-la como despesa separada manual. Funciona, mas é a fonte do problema atual em câmbio.

---

## 5. Preservação do histórico e da proveniência

### 5.1 Estado atual

- `Transaction.provenance` (enum `Provenance`) e `importedRecordId` (linha de origem), com `ImportedRecordLink` para as restantes linhas ([ADR-0024](../decisions/ADR-0024-commitments-fees-and-provenance.md), D16).
- `carryImportedLines()` transfere as linhas dos dois originais para a transferência. Cancelar a transferência liberta-as (`standingLines` em `imported-lines.ts`).
- **A ligação original → transferência não é estruturada.** Existe em três formas fracas:
  - no texto do motivo, gerado com `textOrCode('TRANSFER_PAIR_REASON', { debitId, creditId })` (`transfer-pairing.service.ts`, linha 304);
  - nos motivos das revisões dos originais;
  - na ligação de linhas importadas, que não cobre movimentos sem linha.
- A auditoria `transfer.paired` regista `changedFields: ['kind']`, que indica o campo alterado mas não os originais.
- `TransactionRevision` guarda o estado anterior, mas, como visto na secção 2, de forma incompleta.

### 5.2 Impacto nos invariantes

- **I6.** Se a proveniência passar a incluir dados de conta ou descrição completa em auditoria, é preciso verificar a redação. Identificadores de movimento não são dados sensíveis; descrições de banco podem ser.
- **I8.** Reconstrução histórica exige a ligação estruturada.

### 5.3 Riscos

- Reconstrução por pesquisa de texto no motivo é frágil e pode falhar com traduções ou alterações do texto.
- Sem ligação estruturada, a opção 1 não é implementável com segurança.

### 5.4 Opção recomendada

**Tabela de pares** (uma linha por emparelhamento): `id`, `householdId`, `debitTransactionId`, `creditTransactionId`, `transferTransactionId`, `createdAt`, `createdByUserId`, e `revertedAt` / `revertedByUserId` / `revertedEventId` preenchidos só na reversão. Esta tabela é uma **migração nova e aditiva**, não altera migrações já aplicadas (AGENTS.md). Exige ADR (ADR-0049).

---

## 6. Decisão estrutural e ADR proposto

As opções 1 e 5 mudam o modelo de dados e o significado de "anulado" para pares. Isto é uma decisão estrutural (AGENTS.md: "decisões que exigem ADR"). Por isso, propõe-se o **[ADR-0049](../decisions/ADR-0049-desemparelhamento-reversivel-e-proveniencia.md)** com estado **Proposto**. Não é aceite. Não cria migração nem código.

As opções 2, 3 e 4 não exigem ADR por si só: a 2 é um snapshot dentro de um campo `Json` existente; a 3 é uma decisão de comportamento; a 4 é um contrato da API que precisa de aprovação, não de ADR.

---

## 7. Perguntas ao proprietário

1. **Primeira fase da reversão:** aceitar a restrição a pares bancários simples (secção 1.4, ponto 3)?
2. **Tarifa no emparelhamento (opção 4):** autorizar a mudança do contrato `POST /transfers/pair`?
3. **Taxa implícita (opção 3):** deixar de gravar a `ExchangeRate` `MANUAL` na confirmação de pares multimoeda?
4. **ADR-0049:** levar a discussão à decisão, ou manter como rascunho?

---

## 8. O que não foi verificado

- **Nenhum teste foi corrido** e nenhum código foi alterado. A análise foi feita lendo o código e os documentos citados.
- **A reimportação criar movimentos novos** (secção 2.1) vem do issue e não foi reproduzida.
- **Estimativa de 5–8 dias** do comentário no issue (07/12/2026) não foi validada; foi feita sem leitura do código.
- **Comportamento de `releaseCharge` e `revokeStaleAdjustments`** foi identificado pelo nome e pela posição em `cancelInTx`; não li os corpos destas funções.
