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

## Validação orientada à cobertura

A testagem é "completa" quando os critérios de aceitação estão demonstrados por
testes que passam. **Não** é completa apenas por:
- Correr testes em todas as camadas (unitária, E2E, browser, servidor).
- Classe de risco (R1, R2, R3).
- Complexidade do código.

Para cada critério de aceitação:

1. Confirmar que um teste o exercita.
2. Confirmar que esse teste passa.
3. Se todos os critérios estão cobertos e passam: testagem está completa.

**Não fazer:**
- Adicionar testes noutras camadas "apenas para estar seguro".
- Saltar testes numa camada porque estão noutra.
- Usar disponibilidade de ferramenta como razão para testar (p.ex., "browser
  está disponível, logo correr testes em browser" não é um critério).

**Exemplo:** Há um teste de componente válido que prova um critério de UI.
Não correr também testes E2E ou em browser a menos que demonstrem um critério
que o teste de componente não pode (p.ex., comportamento de foco
multi-janela).

## Relatar

Para cada cenário: commit, comando, ambiente, semente, número de rondas e
frequência. Separar **executado**, lido no código, inferido e **não verificado**.
Verde não prova ausência. Um passo saltado pelo CI não foi corrido.
Como QA independente, usar instrumento próprio e não imitar o teste do autor.
Registar quais critérios foram verificados e quais estavam já cobertos por
testes do PR.
