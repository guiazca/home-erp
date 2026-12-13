---
name: home-erp-coverage-gaps
description: Usar quando se procuram lacunas de teste no Home ERP, sobretudo em código financeiro, de isolamento entre households, de importação ou de integridade, ou quando se decide que testes acrescentar antes de um PR.
---

# Lacunas de cobertura no Home ERP

Método normativo: [Standard, secção 3.0](../../docs/engineering/01-engineering-standard.md)
(validação orientada à cobertura de critérios). A cobertura de linhas **não** é
critério de aprovação. O método principal é o de critérios, descrito abaixo; a
medição de cobertura é uma ferramenta de apoio.

Regras de teste, com os achados da QA-001:
[qualidade dos testes](../home-erp-development/references/classes/qualidade-dos-testes.md)
e a skill [`home-erp-testing`](../home-erp-testing/SKILL.md).

## Medição de cobertura (ferramenta disponível)

Desde 13/12/2026 há `@vitest/coverage-v8` 3.2.7 em `apps/api`, `apps/web` e
`apps/backup-agent` ([ADR-0031](../../docs/decisions/ADR-0031-medicao-de-cobertura.md));
comandos em [cobertura dos testes](../../docs/engineering/02-cobertura-dos-testes.md#medição-de-cobertura-ferramenta).
Ao usá-la:

- Localiza módulos sem cobertura como ponto de partida do passo 1; não substitui o passo 3.
- Um ficheiro a 0% é uma pergunta («há critérios de produto aqui?»), não uma lacuna por si só.
- Uma percentagem alta não prova um critério: cada critério liga-se a um teste concreto.
- Sem limiar nem percentagem mínima, e fora do CI.

## Método

1. **Escolher o alvo por risco.** Por ordem:
   - isolamento por `household_id` (I1), em cada rota que lê dados privados, incluindo
     ficheiros, exportações, pesquisa e ids aninhados;
   - integridade financeira (I8): correções, saldos, faturas, cancelamentos, duplicados;
   - importação: validação, deduplicação, confirmação atómica;
   - autenticação e autorização (I2, I3).
   Código de interface e formatação fica para o fim.
2. **Listar os critérios, não as linhas.** Para cada módulo do alvo, escrever as
   regras observáveis (por exemplo: «o saldo de um cartão não inclui uma compra
   cancelada»). Cada regra é um critério.
3. **Mapear critério → teste.** Para cada critério, identificar o teste que o
   exercita e confirmar que **falha** se a regra se partir. Um critério sem teste,
   ou com um teste que nunca foi visto vermelho, fica como lacuna.
4. **Escrever o teste em falta.** Comportamento, não implementação. Oráculo
   independente: nunca a função testada nem uma cópia dela.
5. **Dados sintéticos.** Nenhum dado pessoal real em fixtures ou seeds (I5).
   Montantes em decimal, nunca `number` ou `float` (ADR-0013).
6. **Defeito conhecido:** teste de regressão a falhar antes da correção.

## Saída

Registar no PR, como manda o Standard 3.0:

| Módulo | Critério | Teste que o demonstra | Falha se a regra se partir? | Lacuna |
| --- | --- | --- | --- | --- |

Critérios sem cobertura ficam listados com a razão. Não se escreve «coberto» sem
ligação a um teste concreto.

## Limites

- Não se remove nem se salta um teste para o número subir ou descer. Um teste
  falhado é reportado com o output.
- Não se acrescentam testes noutra camada «por segurança» (Standard 3.0).
- Testes de browser só entram quando há um critério que só o browser pode demonstrar,
  e isso fica escrito no PR.

## Antes de começar

0. **[Antes de qualquer tarefa](../home-erp-development/references/antes-de-comecar.md).**

A [proporção](../home-erp-development/references/proporcao.md) devida decide quanto desta skill aplicar.
