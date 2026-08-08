# Definição dos Gates

**Estado:** aprovado no Gate 0

Define o que é um Gate, o que é preciso para o abrir e o que é preciso para o
aprovar. A sequência concreta está em
[docs/plans/00-roadmap-gates.md](../plans/00-roadmap-gates.md).

---

## O que é um Gate

Um Gate é uma unidade de trabalho com escopo fechado, critérios de aprovação
verificáveis e uma decisão expressa do proprietário no fim.

Os Gates existem por uma razão concreta: este projeto tem um escopo naturalmente
enorme — finanças, agenda, saúde, fitness, património, documentos, IA — e um único
mantenedor. Sem fronteiras rígidas, o resultado previsível é um sistema com dez
módulos meio-feitos e nenhum em que se possa confiar com dados reais.

## Estrutura obrigatória de um Gate

Todo o Gate documenta, antes de começar:

| Secção | Conteúdo |
| --- | --- |
| **Objetivo** | O que passa a ser possível no fim |
| **Escopo** | O que está incluído |
| **Não-objetivos** | O que fica explicitamente de fora |
| **Critérios de entrada** | O que tem de estar verdadeiro para abrir |
| **Critérios de aprovação** | O que tem de ser demonstrado para fechar |
| **Testes** | Que testes produzem essa demonstração |
| **Evidências** | Que artefactos ficam como prova |
| **Rollback** | Como desfazer |
| **Documentação** | O que é atualizado |
| **Revisão** | Que revisões são necessárias |
| **Decisão do proprietário** | O que só o proprietário pode decidir |

A secção de **não-objetivos** é tão vinculativa quanto a de escopo.

## Regra de aprovação

**Nenhum Gate é aprovado porque o código compila.**

Aprovação exige:

1. Todos os critérios de aprovação demonstrados com evidência.
2. Testes executados, com output guardado — não "os testes passam", mas o
   resultado.
3. Documentação atualizada, incluindo `current-state`.
4. Plano de rollback verificado como exequível.
5. Revisão de segurança quando o Gate toca em autenticação, autorização, dados
   sensíveis, ficheiros ou integrações.
6. Decisão expressa e registada do proprietário.

Um relatório de Gate que declare sucesso sem evidência é tratado como defeito do
processo.

## Regra de sequência

Um Gate abre apenas depois de o anterior estar aprovado. Trabalhar em paralelo em
dois Gates é uma violação do protocolo.

A única exceção é documentação e planeamento do Gate seguinte, que pode ser
preparada durante o Gate atual — mas não implementada.

## Regra de não-antecipação

Não se implementa código de um Gate futuro por antecipação, mesmo que pareça
barato, mesmo que o código seja bom, mesmo que "já que estamos aqui".

Motivo: código escrito antes dos casos de uso do seu Gate é código escrito contra
requisitos imaginados. Sai mais caro corrigi-lo do que escrevê-lo mais tarde com
informação real.

O mesmo se aplica ao modelo de dados: não se desenham todas as tabelas antes dos
casos de uso do Gate correspondente.

## Quando um Gate é reprovado

Um Gate reprovado não é uma falha do projeto — é o processo a funcionar.

Ações possíveis:

- Corrigir e voltar a submeter.
- Reduzir o escopo, movendo parte para um Gate posterior.
- Reverter o trabalho e reabrir o Gate com um plano diferente.

O que não é aceitável é aprovar com ressalvas informais e seguir em frente.

## Registo

Cada Gate produz um relatório em [docs/reports/](../reports/), com evidências.
Quando um Gate fecha, o `current-state` é atualizado e o snapshot anterior move
para [docs/history/](../history/).
