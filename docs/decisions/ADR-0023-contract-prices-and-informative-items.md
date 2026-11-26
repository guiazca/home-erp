# ADR-0023 — Preços de contrato com data de vigência, faturas negativas e cobranças descartadas

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-11-26 |
| **Gate** | 3 |
| **Aprovador** | Proprietário (26/11/2026: D13 e D17) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Mudar o valor de um contrato fazia as faturas passadas serem comparadas com o
preço novo. Uma fatura negativa não tinha significado definido, e uma cobrança
que nunca chegaria não se podia encerrar.

## Decisão

### Preços com data (D13)

1. `contract_price_versions` guarda natureza, valor, desconto, validade do
   desconto e **tolerância**, a partir de uma data. A tolerância entra porque
   também muda o resultado de uma comparação.
2. Cada comparação usa a versão da sua data: o **fim do período** de uma fatura;
   a data de um débito sem fatura. Antes da primeira versão, usa-se a primeira.
3. Alterar o preço cria uma versão **desde hoje** (ou desde o início, se o
   contrato ainda não começou). Pode indicar-se outra data:
   - nunca anterior à última versão, nem ao início do contrato;
   - **no passado, só com confirmação explícita**, porque muda comparações desses
     períodos;
   - na mesma data da última, é uma correção: a anterior fica marcada como
     substituída, não é apagada.
4. Mudar outros campos não cria versões. As colunas do contrato guardam os
   valores da última versão.

⚠️ **Limite:** a migration dá a cada contrato existente **uma** versão desde o
início, com os valores atuais. Alterações anteriores não tinham data e **não se
reconstroem**.

### Fatura negativa (D17)

É um **crédito informativo** do fornecedor: aparece no calendário sem valor a
pagar, não entra em totais, não é dinheiro recebido **nem receita**, não aceita
débitos, não se compara com o contrato, não substitui uma cobrança esperada nem
serve de fatura anterior numa comparação de consumo. Não há compensação
automática com outra fatura.

### Cobrança que não vai chegar (D17)

Uma cobrança esperada ou em falta pode ser **descartada**, com motivo. Fica
registado quem e quando, o alerta é fechado com o motivo, a linha e o histórico
ficam, e nenhum movimento é criado. Não volta a ser gerada para o mesmo período.
Contra um pagamento em simultâneo, só uma das ações vence. **Não se desfaz**:
isso seria funcionalidade nova.

## Confirmação do proprietário (26/11/2026)

Interpretações da implementação aprovadas: o preço válido a partir de hoje por omissão (data passada só com confirmação) e o descarte de cobranças sem reversão na interface.
