# ADR-0012 — UUIDv7 gerado pela aplicação como identificador

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

Identificadores aparecem em URLs, em ficheiros exportados, em referências entre
módulos e em registos de auditoria. A escolha afeta privacidade, desempenho de
índices e a facilidade de importações e sincronizações futuras.

## Decisão

**UUIDv7 gerado pela aplicação**, através de uma biblioteca aprovada.

## Alternativas consideradas

### Inteiros sequenciais

Recusado. Expõem contagens — quantas transações existem, quantos utilizadores, a
que ritmo o sistema cresce — a quem observe URLs. Permitem enumeração trivial: se
o isolamento por household falhar num único endpoint, o atacante percorre os
identificadores em ordem. Num sistema com dados financeiros e médicos, isso
transforma uma falha pontual de autorização numa fuga completa.

### UUIDv4

Recusado. Resolve a privacidade mas é completamente aleatório, o que fragmenta
índices B-tree: cada inserção cai numa página arbitrária. Com tabelas de transações
e de auditoria a crescer continuamente, o custo acumula.

### ULID

Considerado seriamente — tem as mesmas propriedades de ordenação temporal do
UUIDv7. Recusado por o UUIDv7 ser um formato UUID normalizado, diretamente
suportado pelo tipo `uuid` do PostgreSQL e por todo o ferramental existente.

### Geração pela base de dados

Recusado. Gerar o identificador na aplicação permite conhecê-lo **antes** da
escrita, o que simplifica o outbox, as importações em lote e a construção de grafos
de objetos relacionados numa única transação.

## Consequências

### Positivas

- Não expõe contagens nem permite enumeração.
- Aproximadamente ordenável por tempo, o que preserva localidade de índice.
- Identificador conhecido antes da escrita.
- Facilita importações, deduplicação e sincronizações futuras.
- Formato UUID normalizado, suportado nativamente pelo PostgreSQL.

### Negativas

- 16 bytes por chave, contra 4 ou 8 de um inteiro.
- Ilegível para um humano: mais difícil de comunicar verbalmente ou anotar.
- Revela o **momento de criação** do registo, por ser ordenável por tempo.

### Riscos aceites

A revelação do instante de criação é aceite: quem vê o identificador de um registo
já está autorizado a vê-lo, e o instante de criação não é, neste sistema, um dado
mais sensível do que o próprio registo.

Para entidades que precisem de referência legível por humanos — número de fatura,
referência de importação — usa-se um campo próprio, separado do identificador
técnico.

## Regras adicionais

- Identificadores nunca são reutilizados.
- Identificadores de entidades privadas não aparecem em URLs partilháveis fora do
  contexto autenticado.
- A posse de um identificador **nunca** é tratada como autorização.
