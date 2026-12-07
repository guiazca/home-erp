# ADR-0030 — Janelas de dias da ligação de linhas importadas a movimentos manuais

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-07 |
| **Gate** | 1.0.0 (congelamento funcional) |
| **Aprovador** | Proprietário (conversa de 7/12/2026) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

Ao importar um extrato, uma linha pode corresponder a um movimento manual já registado (issue #123, DE-11). Três regras usam janelas de dias diferentes:

- **Sugestão:** o ecrã só oferece um candidato até 2 dias de distância.
- **Pesquisa e duplicados prováveis:** procuram movimentos de mesmo valor, conta e moeda até 3 dias.
- **Aceitação na API:** `linkRecord` aceita a ligação até 5 dias.

Antes deste ADR, a diferença não estava documentada como intencional. A revisão do PR #161 identificou-a como ponto a confirmar.

## Decisão

As três janelas são intencionais e mantêm-se:

1. Sugerir uma ligação: até **2 dias**.
2. Procurar duplicados prováveis: até **3 dias**. Uma linha a 3 dias fica sinalizada, mas não é oferecida para ligação.
3. Aceitar uma ligação na API: até **5 dias**, com a mesma regra de montante, conta, moeda e household.

Nenhuma janela muda com este ADR.

## Alternativas consideradas

### Alternativa A: unificar em 2 dias

Seria mais simples de explicar. Recusada, porque deixaria a API a aceitar menos do que hoje, sem ganho de segurança: a ligação já exige ação explícita e valores iguais.

### Alternativa B: unificar em 3 dias

Alinharia a sugestão com a pesquisa de duplicados. Recusada pelo mesmo motivo: a ligação na API continuaria a aceitar 5 dias, e a mudança só traria confusão.

## Consequências

### Positivas

- O comportamento fica registado e pode ser verificado nos testes.
- Quem lê o código deixa de confundir as três janelas com um erro.

### Negativas

- Três números diferentes continuam a exigir explicação a quem não conhece a regra.
