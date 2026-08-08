# ADR-0006 — REST com OpenAPI; GraphQL rejeitado inicialmente

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-08-08 |
| **Gate** | 0 |
| **Aprovador** | Proprietário |

## Contexto

Há um único consumidor da API — o frontend deste repositório. Os casos de uso são
predominantemente CRUD, importação de ficheiros, listagens paginadas e relatórios.
Os dados servidos são financeiros e, mais tarde, médicos.

## Decisão

**REST com contrato OpenAPI gerado pelo backend.** GraphQL é rejeitado para a
fundação.

## Alternativas consideradas

### GraphQL

Recusado, por quatro razões, sendo a terceira decisiva:

1. **Documentação e inspeção.** OpenAPI dá documentação direta e endpoints
   testáveis manualmente com ferramentas comuns — importante para quem depura
   sozinho.
2. **Semântica HTTP.** Caching, códigos de estado e idempotência são nativos em
   REST e reconstruídos à mão em GraphQL.
3. **Autorização.** Em REST o ponto de controlo é o endpoint. Em GraphQL é cada
   campo de cada resolver, e um grafo que atravessa entidades. Num sistema onde a
   falha de autorização expõe dados financeiros e médicos de outro household, a
   superfície de erro de GraphQL é substancialmente maior.
4. **Custo de consultas.** GraphQL permite ao cliente compor consultas
   arbitrariamente pesadas contra a base de dados, o que exige limitação de
   profundidade e de complexidade — mais infraestrutura para conter um problema que
   REST não cria.

O benefício clássico de GraphQL — evitar sobre-obtenção com muitos clientes
heterogéneos — não se aplica: há um cliente, escrito pela mesma pessoa, gerado a
partir do mesmo contrato.

### tRPC

Recusado. Elimina a fronteira de contrato ao acoplar cliente e servidor por tipos
partilhados, o que contraria diretamente
[ADR-0008](ADR-0008-generated-api-client.md), e dificulta o consumo por qualquer
cliente futuro que não seja este frontend.

## Consequências

### Positivas

- Contrato explícito, versionado e inspecionável.
- Autorização concentrada em pontos verificáveis por teste.
- Geração trivial de cliente TypeScript.
- Sem risco de consultas arbitrárias do cliente.

### Negativas

- Ecrãs compostos podem exigir várias chamadas ou endpoints agregadores.
- Sobre-obtenção pontual em respostas desenhadas para vários ecrãs.

### Riscos aceites

O dashboard financeiro e as vistas de auditoria — contrato × fatura × banco — são
naturalmente compostos e poderão precisar de endpoints agregadores dedicados. Isso
é aceite como desenho normal de REST, não como sinal de falha.

## Quando reconsiderar

Evidência medida, não preferência:

- número de chamadas por ecrã que degrade a experiência de forma observável;
- sobre-obtenção quantificada em volume de dados desnecessários;
- surgimento de um segundo cliente com necessidades de dados genuinamente
  diferentes.
