# ADR-0057 — A base de dados garante o equilíbrio do livro e não deixa reescrever linhas

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-26 |
| **Gate** | Fora de Gate (integridade financeira; complementa a ADR-0013) |
| **Aprovador** | Proprietário (26/12/2026, achado FIN-005 da auditoria financeira) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

A soma das linhas de um movimento ser zero, por moeda, só era verificada no
`LedgerService`. A base recusava linhas sem destino, a zero ou com moeda em
minúsculas, mas aceitava um movimento desequilibrado ou a reescrita do montante de uma
linha já contabilizada. Um caminho novo de código, um script ou uma correção manual em
SQL podiam alterar saldos sem deixar rasto.

## Decisão

1. Um *constraint trigger* diferido (`postings_balanced`) recusa, no `COMMIT`, um
   movimento cujas linhas não somem zero em cada moeda, depois de inserções ou
   eliminações.
2. Um *trigger* (`postings_immutable`) recusa mudar o movimento, a conta, o montante ou
   a moeda de uma linha. A categoria, a nota e a conversão continuam alteráveis.
3. As linhas que já existem não são verificadas: a atualização não falha por dados
   antigos.
4. A aplicação mantém as suas verificações, para o erro ser legível, e soma os valores
   já arredondados a 6 casas, como a coluna os guarda.

## Alternativas consideradas

### Só a aplicação

Era o estado anterior. Depende de todo o código futuro se lembrar da regra.

### Também proibir eliminar linhas

Um movimento apaga-se inteiro em cascata (por exemplo, ao eliminar um agregado). O
equilíbrio já impede apagar só uma linha.

## Consequências

### Positivas

Um saldo deixa de poder ser alterado por um lançamento desequilibrado ou por uma linha
reescrita, venha de onde vier.

### Negativas

Uma reparação manual de dados tem de substituir as linhas do movimento numa única
transação, ou desligar os *triggers* explicitamente
(`SET LOCAL session_replication_role = replica`, como superutilizador). Cada linha
inserida custa uma soma por movimento no `COMMIT`.

### Riscos aceites

Quem tem acesso de superutilizador à base continua a poder contornar a regra. Os
*triggers* protegem contra erros, não contra o administrador.

## Quando reconsiderar

Se uma importação em lote medida passar a ser limitada por esta verificação.
