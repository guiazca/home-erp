---
name: home-erp-testing
description: Usar quando se vai testar, reproduzir um defeito, planear ou fazer QA no Home ERP, escrever testes de regressão, ou decidir o que correr antes de um PR, em qualquer módulo.
---

# Testar no Home ERP

O que é **obrigatório** está no
[Standard](../../docs/engineering/01-engineering-standard.md), secções 3, 5 e 11.
Aqui está como encontrar o que a suite deste projeto já deixou passar.

**O esforço de teste segue o risco**
([proporção e autonomia](../home-erp-development/references/proporcao.md)).

## Método

0. **[Antes de qualquer tarefa](../home-erp-development/references/antes-de-comecar.md).**
   Antes de criar, alterar ou apagar num ambiente, o
   [procedimento seguro](references/ambientes.md): verificar o que os guiões fazem
   de facto e confirmar o alvo. Um comando de uma referência não dispensa isso.
1. Ver o que a alteração toca e abrir as classes correspondentes (tabela na
   *skill* [`home-erp-development`](../home-erp-development/SKILL.md)); aplicar
   **«Detetar»** de cada uma.
2. Atacar primeiro: resposta perdida; a operação contra a que a invalida; o
   limite da lista mais um; datas e números ambíguos; rede cortada; outro
   household e só leitura; e o que acontece ao backup com dados novos.
3. Usar um **oráculo próprio**, nunca o código testado. Num teste novo, **vê-lo
   falhar** (na base ou com o defeito plantado).
4. Escolher o que correr: [o que cada comando prova](references/o-que-correr.md).
5. Montar e desmontar ambientes pelo procedimento do passo 0.

## Relatar

Para cada cenário: commit, comando, ambiente, semente, número de rondas e
frequência. Separar **executado**, lido no código, inferido e **não verificado**.
Verde não prova ausência. Um passo saltado pelo CI não foi corrido.
Como QA independente, usar instrumento próprio e não imitar o teste do autor.
