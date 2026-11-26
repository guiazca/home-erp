# Dúvidas em aberto

Regras que **não** são decididas pelo agente. Enquanto uma dúvida estiver aberta,
o comportamento fica como está. Cada uma tem uma recomendação, que não é uma
decisão.

| Id | Tema | Pergunta | Recomendação | Estado |
| --- | --- | --- | --- | --- |
| S1 | Segurança | O limite de login é só por (IP, email). Acrescentar um teto por conta, independente do IP? E um teto por IP para vários emails? | Teto por endereço (por exemplo 30 falhas em 10 minutos); sem teto por conta, que deixaria qualquer pessoa bloquear o dono | Aberta |
| C2 | Cartões | Uma devolução **maior do que o que falta pagar** na fatura do seu ciclo, ou numa fatura já paga, ou num ciclo sem fatura: o que deve acontecer? (a) crédito que abate a fatura seguinte; (b) fatura do ciclo fica com saldo a favor; (c) escolha manual. **Hoje:** fica registada, a dívida do cartão fica certa, nenhuma fatura muda e a API responde `cardCredit: NOT_APPLIED` | (a), como fazem os bancos, mas exige definir como se mostra e como se paga | Aberta |
| C3 | Cartões | Movimentos **já registados** na conta de um cartão sem fatura: atribuí-los altera totais já vistos. Corrigir? Com que confirmação? **Hoje:** ficam como estão | Listar os afetados e deixar confirmar um a um | Aberta |
| C4 | Cartões | Uma linha **positiva importada** de um extrato de cartão pode ser uma devolução ou o **pagamento** da fatura. Tratá-la como devolução reduziria o total e o pagamento contaria duas vezes. **Hoje:** é registada como receita, fora da fatura | Perguntar linha a linha («devolução» ou «pagamento»), como nos cartões alimentação | Aberta |
| C5 | Cartões | A interface **não tem forma de registar uma devolução num cartão** (o formulário de receita e a importação só oferecem contas de ativo). Acrescentar é funcionalidade nova | Depois de C2 e C4, uma ação «Registar devolução» na página do cartão | Aberta |
| C6 | Cartões | Emparelhar como **transferência** o débito do banco com o crédito importado no cartão cria uma transferência, que **não marca a fatura como paga** | Quando um dos lados é um cartão, propor «pagamento de fatura» | Aberta |
| C7 | Reembolsos | Um reembolso que deixa o **pago abaixo do faturado**: o fornecedor reduziu a fatura (nota de crédito, nada em dívida) ou o valor volta a estar em dívida? **Hoje:** a fatura fica como estava (paga) e a auditoria assinala o valor. Nota: um **estorno de cartão alimentação** já reduz o pago, regra anterior que se manteve | Perguntar ao ligar: «a fatura foi reduzida» ou «volta a estar em dívida» | Aberta |
