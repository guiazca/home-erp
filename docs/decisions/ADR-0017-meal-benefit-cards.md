# ADR-0017 — Cartões alimentação/refeição como conta de valor armazenado no ledger

| Campo | Valor |
| --- | --- |
| **Estado** | **Aceite em princípio** (proprietário, 26/11/2026): o saldo não integra o património líquido nem os rendimentos monetários, e aparece separado nos relatórios ([issue #24](https://github.com/guiazca/home-erp/issues/24)) |
| **Data** | 2026-11-26 |
| **Gate** | 3 (financeiro), sob o mandato F-FIN-IMPL; só dados fictícios |
| **Aprovador** | Proprietário |
| **Substitui** | — |
| **Substituído por** | — |

> **26/11/2026:** o efeito de um estorno no pago de uma fatura de serviço passa a
> seguir [ADR-0022](ADR-0022-bill-settlement.md).

## Contexto

Um cartão alimentação/refeição tem saldo próprio, é carregado pelo empregador e só
serve para certas compras. Não é conta bancária nem cartão de crédito. A issue #24
exige: carregamento que não seja receita bancária livre, despesa contada uma única
vez (mesmo em pagamentos mistos), estornos ligados à compra, saldos separados das
contas bancárias e isolamento por household.

No código atual, saldos e dashboard tratam toda a conta `ASSET` como dinheiro; os
relatórios contam `kind IN (EXPENSE, INCOME)`; os orçamentos contam `EXPENSE`; o
dashboard do mês conta linhas de categoria de qualquer tipo de transação.

## Decisão

1. **O cartão é uma `FinancialAccount`** com `kind = ASSET` e o tipo novo
   `MEAL_BENEFIT`. Saldo derivado, moeda, país, emissor (instituição), titular,
   arquivo e auditoria são os das contas. Não há tabela nova nem segundo livro.
   Os últimos 4 dígitos e a previsão de carregamento ficam em `extraIdentifiers`.
   Nunca se guarda número completo, PIN ou credenciais.
2. **Carregamento do empregador = tipo novo `BENEFIT_LOAD`**: linha no cartão (+)
   contra a categoria de sistema «Carregamentos de benefícios» (−). Por ter tipo
   próprio, fica fora de receitas, despesas e orçamentos, e mostra-se à parte.
3. **Compra = `EXPENSE` normal** debitada no cartão. A despesa aparece uma vez,
   na categoria, nos relatórios e orçamentos existentes.
4. **Pagamento misto = uma só `EXPENSE`** com duas linhas de conta (cartão e conta
   bancária ou dinheiro) e uma linha de categoria com o total. As vistas por
   titular repartem a despesa pela proporção paga por cada conta.
5. **Estorno = `EXPENSE` de sinal contrário**, na data do estorno, ligada à compra
   por `transactions.reversalOfId`. A soma dos estornos nunca excede o que o
   cartão pagou. Uma compra com estornos ativos não se anula nem se
   recategoriza.
6. **Carregamento feito pelo próprio** (banco → cartão, mesma moeda) é uma
   `TRANSFER` normal.
7. **Regras impostas no ledger**, ponto único de escrita: uma conta
   `MEAL_BENEFIT` não recebe `INCOME` nem `CARD_PAYMENT`, e o dinheiro não sai
   dela por transferência. Também não paga faturas de cartão nem entra no
   emparelhamento de transferências ou na importação (por agora).
8. **Património:** os saldos de benefícios ficam **fora** do saldo bancário, dos
   totais por moeda e do património líquido, e mostram-se numa secção própria.

> **Atualização de 26/11/2026.** Os reembolsos recebidos em dinheiro são
> ligações próprias ([ADR-0019](ADR-0019-refund-links.md)). Os estornos deste ADR
> mantêm-se: voltam ao cartão. Somados, estornos e reembolsos ligados nunca
> ultrapassam o bruto da compra. A referência abaixo ao desenho «por aprovar» é
> a situação à data da decisão.

## Alternativas consideradas

- **Carregamento como `INCOME`.** Infla a receita disponível, que é o que a issue
  proíbe, e obrigaria a excluir por categoria em cada relatório.
- **Carregamento como `ADJUSTMENT`.** Confunde um facto periódico com acertos de
  saldo.
- **Tabela e ledger próprios.** Duplicaria saldos, auditoria, arquivo e
  relatórios.
- **Tabela de ligações genérica (desenho de reembolsos).** O
  [desenho de reembolsos](../plans/10-reembolsos-desenho.md) continua por aprovar e
  liga *créditos já existentes*. Aqui o estorno nasce já ligado. `reversalOfId` só
  é escrito pelo módulo de benefícios e não decide as questões desse desenho.

## Consequências

### Positivas

Reutiliza ledger, relatórios, orçamentos, isolamento e auditoria. A migration é
aditiva (dois valores de enum e uma coluna opcional).

### Negativas

Todo o código que trate `ASSET` como dinheiro tem de excluir `MEAL_BENEFIT`; um
caminho novo que se esqueça volta a misturar os saldos. Um valor de enum não se
remove com facilidade: reverter exige restaurar um backup anterior à migration.

### Riscos aceites

O saldo pode ficar negativo se os registos forem feitos fora de ordem; o sistema
mostra-o em vez de bloquear. Dois pedidos iguais sem chave de idempotência criam
dois movimentos (a interface envia sempre a chave).

## Decisão do proprietário (26/11/2026)

- O saldo **não** integra o património líquido convencional nem os rendimentos
  monetários.
- Aparece **separadamente** nos relatórios de benefícios, carregamentos, despesas
  e **poder de compra disponível** (dinheiro e benefícios mostrados lado a lado,
  com a soma identificada como poder de compra, nunca como património).
- **Evitar a dupla contagem com salários:** o salário regista-se pelo valor
  efetivamente depositado; o subsídio carregado no cartão é só carregamento.

Titulares sem login passaram a ser possíveis com o
[ADR-0018](ADR-0018-people-holders-and-invites.md).

## Questões em aberto

1. Vista fiscal anual dos carregamentos: não pedida.
2. Pagamento misto com cartão de crédito como segundo meio: não suportado.

## Quando reconsiderar

Quando um emissor exigir saldos com validade por carregamento, ou quando a
importação de extratos de benefícios for aprovada.
