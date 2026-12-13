# ADR-0031 — Medição de cobertura com `@vitest/coverage-v8`, sem limiar e fora do CI

| Campo | Valor |
| --- | --- |
| **Estado** | Aceite |
| **Data** | 2026-12-13 |
| **Gate** | Fora de Gate: ferramenta de medição autorizada pelo proprietário, durante o congelamento funcional |
| **Aprovador** | Proprietário, 13/12/2026 (autorização expressa da dependência) |
| **Substitui** | — |
| **Substituído por** | — |

## Contexto

O projeto não tinha forma de medir a cobertura dos testes. A skill
`home-erp-coverage-gaps` e o [Standard 3.0](../engineering/01-engineering-standard.md#30-coverage-driven-validation)
dizem que a validação é por critérios de aceitação, não por percentagem. Mesmo
assim, uma medição objetiva ajuda a encontrar ficheiros sem qualquer teste, por
exemplo os de arranque e de linha de comandos da API. Não se sabia qual era a
cobertura atual de nenhum dos três pacotes.

Restrições: o Vitest está na versão 3.2.7 nos três pacotes (`apps/api`,
`apps/web`, `apps/backup-agent`) e o `@vitest/coverage-*` tem de ter exatamente a
mesma versão. A base de integração é PostgreSQL real, só em local. A
[política do projeto](../constitution/02-architecture-principles.md#7-testes-como-evidência-não-como-ritual)
diz que os testes são evidência, não ritual, e não se medem por percentagem.

## Decisão

1. Instalar `@vitest/coverage-v8` na versão **exata** `3.2.7` como dependência de
   desenvolvimento dos três pacotes que usam o Vitest. A versão não se põe em `^`,
   porque o provedor tem de coincidir com o `vitest` instalado.
2. Medir o backend em três modos (unitários, integração, combinada) e o frontend e
   o backup-agent em modo unitário. Cada modo tem relatório HTML e JSON.
3. **Não definir limiares.** A ferramenta não falha uma execução por percentagem e
   não entra como bloqueio no CI.
4. A medição é executada manualmente, com os comandos documentados em
   [cobertura dos testes](../engineering/02-cobertura-dos-testes.md#medição-de-cobertura-ferramenta).

## Alternativas consideradas

### Alternativa A: limiar mínimo no CI

Recusada agora. Uma percentagem fixa mede linhas executadas, não critérios
verificados, e induziria testes escritos para o número subir. Pode ser revista
quando houver uma base de medição estável e um acordo sobre o que um limiar protege.

### Alternativa B: `@vitest/coverage-istanbul`

Recusada. Instrumenta o código antes de o executar, o que é mais lento e altera o
código medido. Nenhuma necessidade do projeto exige essa instrumentação. Não foi
medida a diferença de resultados entre os dois provedores.

### Alternativa C: não medir

Recusada pelo proprietário, que pediu uma medição de referência antes de decidir a
direção dos testes.

## Consequências

### Positivas

- Há uma medição de referência por pacote e por tipo de teste, com relatórios.
- Os ficheiros de produção sem testes aparecem na medição (0%), em vez de
  desaparecerem.

### Negativas

- Mais uma dependência de desenvolvimento em três pacotes, que tem de acompanhar o
  `vitest` em qualquer atualização (a versão exata obriga a atualizar os dois em
  conjunto).
- A medição combinada da API depende de uma base PostgreSQL descartável e de
  execução em série (`--no-file-parallelism`).
- Um número alto pode ser lido como garantia. A leitura documentada é que a
  cobertura de linhas não prova que um critério foi verificado.

## Reversão

Remover as três dependências, os scripts `test:coverage*`, as secções `coverage` das
configurações do Vitest e o `scripts/coverage-by-module.mjs`. Não há estado a migrar.
