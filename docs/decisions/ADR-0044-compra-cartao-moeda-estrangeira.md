# ADR-0044 — Compra no cartão em moeda estrangeira: valor faturado no ledger, valor original informativo

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-19 |
| **Gate** | 2 (dados financeiros e ledger) |
| **Aprovador** | Proprietário (19/12/2026, «avance com tudo que for preciso») |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Um cartão de crédito tem uma moeda de faturação. Uma compra pode ser feita noutra
moeda, por exemplo um cartão em EUR usado no Brasil. O extrato mostra o valor
faturado, já convertido pelo emissor. O sistema recusava qualquer compra cuja
moeda não fosse a do cartão (`transactions.service.ts`, `createExpense`), e isso
está coberto por teste.

O ledger só aceita postings na moeda de cada conta, e o saldo é validado moeda a
moeda. Lançar a compra original (BRL) como posting exigiria uma conversão dentro
do ledger, com uma taxa, e isso mudaria o que é um lançamento. Não há, no
repositório, uma fonte de taxas oficial para o emissor, e não se pressupõe acesso
a uma.

Não se sabe com exatidão a taxa que o emissor aplicou. O utilizador tem o valor
faturado, que é o que conta para a fatura, e pode ter o valor original.

## Decisão

1. **O lançamento usa sempre o valor faturado, na moeda do cartão.** Os postings
   não mudam: a conta do cartão e a categoria ficam em EUR, e o saldo e a fatura
   são calculados como hoje.
2. **O valor original e a sua moeda ficam guardados na transação**, em duas colunas
   opcionais (`originalAmount`, `originalCurrency`). São informativos: não entram
   em saldos, fatura nem relatórios de montantes.
3. **Não se aplica taxa de câmbio nem se converte dinheiro.** A taxa implícita
   (`valor faturado ÷ valor original`) pode ser mostrada, mas nunca é guardada como
   verdade nem usada em cálculo.
4. **Validação:** a moeda original tem de ser diferente da do cartão; o valor
   original é positivo e respeita as casas decimais da sua moeda; os dois campos
   vêm juntos ou não vêm. Só se aceita em compras com cartão.
5. **Repetição idempotente:** a comparação do replay inclui o valor e a moeda
   originais. Uma repetição com outro valor original é recusada com conflito, como
   já acontece com outros campos.
6. **Migração aditiva:** duas colunas nulas, sem alterar migrations aplicadas. As
   linhas existentes ficam nulas.

## Alternativas consideradas

### Alternativa A — Lançar o valor original como posting em moeda estrangeira

Recusada. O ledger valida o saldo por moeda, por isso seria preciso um posting de
conversão com taxa, com o risco de a taxa do sistema diferir da do emissor. Isso
muda a semântica de um lançamento financeiro e a fatura passaria a depender de uma
taxa que o sistema inventou.

### Alternativa B — Guardar a taxa como campo de cálculo

Recusada. Uma taxa calculada a partir dos dois valores seria tratada como
verdade. O valor faturado é o único que o emissor garante; a taxa fica implícita.

## Consequências

### Positivas

- A fatura e o saldo não mudam para compras em moeda estrangeira: continuam
  corretos com o valor que o emissor cobra.
- Não há dependência de fonte de taxas nem ligação a serviço externo.
- O utilizador vê o valor original no extrato.

### Negativas

- Não há relatório em moeda original, nem consolidação com taxa datada, para estas
  compras. Fica como trabalho futuro, que exige decisão própria.
- Interface: o formulário de compra ainda não envia os campos novos. Nesta
  entrega só a API e a leitura no extrato estão prontas.
- Um valor original errado não é detetado pelo sistema; a sua exatidão depende da
  pessoa que o regista.
