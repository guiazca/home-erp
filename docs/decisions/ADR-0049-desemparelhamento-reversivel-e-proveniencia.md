# ADR-0049 — Emparelhamento com registo próprio de pares, reversão por evento compensatório e snapshot completo

| Campo               | Valor                                                                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**          | **Fase 1 aceite e implementada** (22/12/2026, proprietário; implementação em [#503](https://github.com/guiazca/home-erp/pull/503)). Fase 2 (reversão para pares com cartão, reembolsos ou parcelas) **não aceite** |
| **Data**            | 2026-12-22                                                                                                                                                                                                         |
| **Gate**            | Fora de Gate (integridade financeira; decisão de modelo)                                                                                                                                                           |
| **Aprovador**       | Proprietário (Fase 1, 22/12/2026)                                                                                                                                                                                  |
| **Substitui**       | —                                                                                                                                                                                                                  |
| **Substituído por** | —                                                                                                                                                                                                                  |

Análise que origina este ADR: [21-emparelhamento-evolucao-analise.md](../plans/21-emparelhamento-evolucao-analise.md), issue [#112](https://github.com/guiazca/home-erp/issues/112). Estado (22/12/2026): a Fase 1 está implementada. Emparelhar grava uma linha em `transfer_pairs`, e desemparelhar é possível para transferências entre contas bancárias sem fatura, parcela, cobrança prevista, reembolso ligado ou fatura de cartão, com snapshot completo dos movimentos (PR #503). Os casos fora dessa restrição são recusados com mensagem explícita. A reversão para os restantes tipos de par fica para a Fase 2, que não está aceite.

## Contexto

Emparelhar duas transações de contas diferentes cancela as duas originais e cria uma transferência (`TransferPairingService.pair()`). Hoje:

- não há caminho para desfazer um par; anular a transferência não repõe os originais;
- a ligação entre original e transferência existe só no texto do motivo e nas linhas importadas;
- a revisão de cancelamento guarda só `status`, `description` e `postings`, pelo que um movimento não pode ser reconstruído por completo;
- o cancelamento tem efeitos colaterais (fatura de cartão, reembolsos, parcelas, cobranças previstas, alertas) que não são revertidos automaticamente.

I8 exige que correções produzam evento com ligação ao estado anterior, motivo, autor e novo estado, e que permitam reconstrução histórica. Hoje essa reconstrução não é completa.

O que **não se sabe**: quantos pares existentes teriam de ser reversíveis (a medir), e se o proprietário quer reversão para pares com cartão ou reembolsos, que é a parte mais complexa.

## Decisão (proposta)

1. **Registo próprio de pares.** Cada emparelhamento cria uma linha numa tabela de pares com `debitTransactionId`, `creditTransactionId`, `transferTransactionId`, autor e data. Os campos de reversão (`revertedAt`, `revertedByUserId`, `revertedEventId`) ficam vazios até haver reversão. A tabela é criada por migração **nova e aditiva**.
2. **Desemparelhar é um evento compensatório**, numa só transação: cancela a transferência com revisão e repõe os originais através de um evento novo que referencia o par. Nunca se volta a pôr `status` de um movimento para trás por edição.
3. **Primeira fase restrita** a pares entre contas bancárias, sem fatura de cartão, sem reembolsos ligados, sem parcela e sem cobrança prevista. Os restantes ficam recusados com mensagem explícita.
4. **Snapshot completo.** A partir da alteração, `cancelInTx()` guarda em `previousState` todos os campos relevantes do movimento e as suas ligações. Revisões anteriores são marcadas como snapshot parcial quando usadas numa recuperação.
5. **Proveniência.** A tabela de pares é a fonte da ligação original → transferência. A auditoria passa a referenciar os identificadores do par, com redação de dados sensíveis conforme I6.

## Alternativas consideradas

### A. Manter irreversível, com confirmação (estado atual)

Aceite pelo proprietário como limitação residual (D11, opção (a)). Mantém-se como **comportamento até este ADR ser aceite**. Recusada como destino: deixa a recuperação dependente de reimportação, que cria movimentos novos, e sem ligação estruturada não há reconstrução histórica (I8).

### B. Reverter por edição de `status`

Recusada. Viola I8: apaga o rasto da anulação e torna a reconstrução impossível.

### C. Só a tabela de pares, sem reversão

Parte da decisão. Dá proveniência estruturada, mas não resolve a recuperação. Pode ser entregue antes, se o proprietário preferir.

### D. Reversão para todos os tipos de par desde já

Recusada para a primeira fase. Exige desenho próprio para pagamentos de fatura (reverter dívida em fatura específica), reembolsos (ligações não são repostas) e parcelas. Risco alto para uma só pessoa a manter.

### E. Ligação sem cancelamento (usada por algumas ferramentas de finanças pessoais)

Manter as duas originais ativas e registar apenas uma ligação que as trata como transferência; desemparelhar remove a ligação. Vantagens: reversão trivial, I8 por construção, sem efeitos colaterais de cancelamento. (Não foi verificado que o Firefly III a use para transferências.) Recusada **para a primeira fase**: exige que todos os pontos que somam movimentos (dashboard, relatórios, orçamentos, exportações, MCP) excluam as originais ligadas. Um só esquecimento duplica despesas ou receitas. Fica como alternativa a reavaliar depois de medir o número de pontos de soma.

## Consequências

### Positivas

- Reversão possível, com rasto completo, sem apagar nada.
- Recuperação integral para movimentos com snapshot completo.
- Ligação par → transferência consultável sem pesquisar texto.

### Negativas

- Nova tabela e nova migração, a manter.
- Snapshots antigos continuam parciais; a UI tem de o indicar.
- Primeira fase deixa casos de cartão e reembolsos sem reversão.

### Riscos a controlar

- Dupla contagem se a reversão repuser os originais sem desfazer a transferência na mesma transação.
- Isolamento: a tabela de pares tem `householdId` e testes negativos entre households.
- Concorrência: a reversão segue a ordem de bloqueios de [ADR-0027](ADR-0027-recurring-lock-order.md) e [ADR-0032](ADR-0032-ordem-de-bloqueios-recuperacao-e-acesso.md).

## Verificação prevista (se aceite)

- Teste de regressão que mostre a perda de campos no snapshot atual, antes da alteração.
- Testes de reversão: saldos antes e depois iguais ao estado anterior ao par; transferência cancelada; originais reativados; rasto de revisão e auditoria presente.
- Testes negativos de isolamento entre households na tabela de pares e na reversão.
- Recusa explícita dos casos fora da primeira fase.

## Referências

- [I8 — Imutabilidade financeira](../constitution/03-security-invariants.md)
- [ADR-0024 — Tarifas e proveniência](ADR-0024-commitments-fees-and-provenance.md)
- [ADR-0046 — Visibilidade por titular](ADR-0046-visibilidade-contas-cartoes-por-titular.md)
