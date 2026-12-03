# ADR-0029 — Atomicidade por movimento nas importações, não por lote

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-03 |
| **Gate** | Remediação 1.0.0 (IMP-014) |
| **Aprovador** | Proprietário, 03/12/2026 |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

IMP-014 identifica que uma importação interrompida deixava movimentos gravados
sem serem contados no lote e na auditoria. O lote ficava em estado `PREVIEWED`
mas tinha movimentos já criados na ledger, quebrando a invariante:
`batch.importedRecords = contagem de transações criadas por este lote`.

A decisão de fundo era escolher entre:
1. **Atomicidade por lote:** ou confirmam-se todos os movimentos do lote, ou
   nenhum é criado. Uma falha a meio aborta a operação e nenhuma transação fica.
2. **Atomicidade por movimento:** cada movimento é atómico isoladamente. Se a
   confirmação falha depois de alguns movimentos, os que já foram gravados
   ficam; os restantes podem ser retentados.

## Decisão

**Manter atomicidade por movimento**, implementada desde PR #80 (27/11/2026).

1. Cada movimento é confirmado numa transação isolada (try-catch em cada
   seleção).
2. Um movimento recusado é reportado em `result.errors` e os restantes
   continuam.
3. Um movimento já importado (repetido) é reportado em `result.skippedLines`.
4. A retentativa da mesma confirmação (p.ex., timeout de rede) é idempotente:
   reconhece os já gravados e só processa os novos.
5. A invariante é: após cada confirmação bem-sucedida,
   `batch.importedRecords ≡ contagem de transações criadas desta batch`.

### Por que

- **Resiliência:** uma interrupção não perde o trabalho já feito. O utilizador
  pode retomar sem começar do zero.
- **Idempotência:** retentativas não criam duplicados. Um pedido de confirmação
  perdido (timeout) não danifica os dados se re-enviado.
- **Simplicidade:** não carece de *rollback* de transações bem-sucedidas ou
  implementação de compensating transactions.

## Alternativas consideradas

### Alternativa A — Atomicidade por lote

Recusada. Exigiria:
- Rejeitar toda a confirmação se qualquer movimento falha.
- Implementar *rollback* de transações já criadas.
- Ou usar transações longas (arriscado com timeouts).

Consequência: um utilizador que carregue 1000 linhas e uma delas falhe teria de
recomeçar do zero, perdendo o tempo de processamento. Vulnerável a falhas de
rede durante a confirmação.

## Consequências

### Positivas

- Confirmação interrompida não perde movimentos já gravados.
- Idempotência automática: retentativas seguras.
- Resumo da importação é natural: chamar confirm de novo com todos os registos
  processa só os que faltam.

### Negativas

- O estado de um lote pode não ser `CONFIRMED` imediatamente após confirm
  voltar, se a operação foi retentada. Requer leitura do `batch.importedRecords`
  e comparação com a contagem esperada.
- Uma falha silenciosa de um movimento (sem ser reportada em `errors`) deixava
  o batch inconsistente. Corrigido em PR #80: todo o erro é reportado ou o
  movimento é criado; nunca fica em branco.

## Validação

Integração em `import-atomic-confirmation.itest.ts`:
- Teste 3: resumo da importação após interrupção (5 movimentos, confirma 2,
  retoma com 5, verifica que os primeiros 2 não duplicam).
- Teste 4: idempotência de confirmação (confirmação repetida de 4 movimentos
  reporta os 4 como já importados, sem duplicar).

Ambos validam a invariante: `batch.importedRecords ≡ contagem de transações
criadas por este lote`.

## Referências

- IMP-014: Importação — Confirmação interrompida: movimentos gravados que o
  lote e a auditoria não contam.
- PR #80 (27/11/2026): Fix das importações, incluindo por-movement atomicity.
- PR #101 (30/11/2026): Testes de regressão para IMP-009 e IMP-014.
