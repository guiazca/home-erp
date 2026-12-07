---
name: home-erp-coverage-gaps
description: Usar quando se procuram lacunas de teste no Home ERP, sobretudo em código financeiro, de isolamento entre households, de importação ou de integridade, ou quando se decide que testes acrescentar antes de um PR.
---

# Lacunas de cobertura no Home ERP

Os testes que importam são os de comportamento. Uma percentagem de cobertura só
serve para localizar onde faltam testes.

## Método

1. **Escolher o alvo por risco.** Prioridade, por ordem:
   - isolamento por `household_id` (I1), em todos os módulos que leem dados privados;
   - integridade financeira (I8): correções, saldos, faturas, cancelamentos, duplicados;
   - importação: validação, deduplicação, confirmação atómica;
   - autenticação e autorização (I2, I3).
   Código de interface e formatação fica para o fim.
2. **Medir.** Ver os scripts de teste em `package.json` (raiz e `apps/api`) antes de
   correr algo. Usar a cobertura do Vitest ou do Jest que o projeto já tenha, sem
   instalar ferramentas novas (o `AGENTS.md` exige aprovação para dependências).
   Registar o número medido, o comando e a data.
3. **Procurar lacunas reais.** Para cada módulo de alto risco, listar caminhos sem
   teste: ramos de erro, recusas de autorização, valores-limite de datas e montantes,
   concorrência em operações de escrita.
4. **Escrever testes de comportamento.** Cada teste descreve uma regra observável.
   Não se escrevem testes só para subir a percentagem. Para isolamento, o teste usa
   dois households e exige recusa em cada endpoint.
5. **Usar dados sintéticos.** Nenhum dado pessoal real em fixtures ou seeds (I5).
   Montantes em decimal, nunca `number` ou `float` (ADR-0013).
6. **Testes de regressão primeiro.** Para um defeito conhecido, o teste falha antes da
   correção e passa depois.

## Saída

| Módulo | Risco | Caminho sem teste | Teste proposto | Tipo (unitário, integração, API) |
| --- | --- | --- | --- | --- |

Incluir o número medido e o comando usado. Sem medição, escrever «não medido».

## Limites

- Não se altera o limiar mínimo de cobertura no CI sem decisão do proprietário.
- Não se remove um teste para baixar o número de falhas. Um teste falhado é reportado.
- Testes de browser e manuais só entram quando cobrem um caminho que os testes de
  API não cobrem, e isso fica escrito no PR.
