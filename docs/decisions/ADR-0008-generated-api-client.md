# ADR-0008 — Cliente da API gerado do OpenAPI, sem DTOs partilhados

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

Estando o frontend e o backend no mesmo monorepo e na mesma linguagem, é tentador
partilhar tipos por importação direta — um pacote `contracts` com os DTOs, importado
por ambos os lados.

A proposta inicial de estrutura previa exatamente isso.

## Decisão

O pacote chama-se **`packages/api-client`** e contém um cliente **gerado a partir
do OpenAPI publicado pelo backend**, com `openapi-typescript`.

Não existe partilha por importação direta de classes, DTOs internos ou entidades
entre backend e frontend.

## Alternativas consideradas

### Pacote `contracts` com DTOs partilhados

Recusado, apesar de ser a opção mais rápida. Três problemas:

1. **Apaga a fronteira.** Se o frontend importa o DTO do backend, o contrato deixa
   de ser a API e passa a ser a estrutura interna do backend. Uma refatoração
   interna torna-se uma alteração de compilação do frontend.
2. **Convida ao vazamento.** Um DTO partilhado tende, com o tempo, a ganhar campos
   internos, decorators de validação do servidor e dependências do domínio.
3. **Não valida nada.** Tipos partilhados garantem que ambos os lados compilam
   contra a mesma definição, não que o servidor devolve efetivamente aquilo. O
   cliente gerado a partir do OpenAPI real testa o contrato publicado.

### Escrever os tipos do cliente à mão

Recusado. Divergência silenciosa garantida.

### Orval ou geradores de cliente completo

Recusado por agora. Geram também a camada de transporte e a integração com a
biblioteca de queries, escondendo comportamento que este projeto prefere explícito.
`openapi-typescript` gera tipos e deixa o transporte à vista.

## Consequências

### Positivas

- A fronteira do sistema é o contrato publicado, não a estrutura interna.
- Refatorações internas do backend não quebram o frontend enquanto o contrato se
  mantiver.
- O contrato é inspecionável e testável de forma independente.
- Qualquer cliente futuro consome o mesmo OpenAPI.

### Negativas

- Existe um passo de geração no fluxo de trabalho, que pode ficar desatualizado.
- Os tipos gerados são menos ergonómicos do que classes escritas à mão.

### Riscos aceites

O risco de o cliente gerado ficar dessincronizado do contrato. Mitigação: a
geração corre em CI e a divergência falha o build; a compatibilidade do cliente
gerado é um dos níveis da pirâmide de testes.

## Quando reconsiderar

Se o passo de geração se tornar um obstáculo constante ao ritmo de trabalho, a
resposta correta é automatizá-lo melhor — não voltar a partilhar DTOs internos.
