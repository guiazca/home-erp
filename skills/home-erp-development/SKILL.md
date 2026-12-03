---
name: home-erp-development
description: Usar quando se vai implementar, corrigir ou desenhar qualquer alteração no Home ERP, em qualquer módulo (API, web, backup, importação, deploy), sobretudo se escrever dados, tratar datas ou montantes, guardar ficheiros, criar registos ou mostrar listas e erros.
---

# Desenvolver no Home ERP

As **regras** estão no [AGENTS.md](../../AGENTS.md) e no
[Engineering Standard](../../docs/engineering/01-engineering-standard.md) e não se
repetem aqui. Esta *skill* traz os **erros que este projeto já cometeu**, para não
os repetir.

**Proporção primeiro:** o esforço segue o risco, e as decisões técnicas simples
tomam-se sem perguntar ([proporção e autonomia](references/proporcao.md)). Estas
referências orientam; não são obstáculos.

## Antes de escrever código

0. **[Antes de qualquer tarefa](references/antes-de-comecar.md):** que branch e que
   versão das regras estou a ler; o que está aprovado, proposto e pendente.
1. Classe de risco e critérios de aceitação (Standard, secções 1 e 2). Confirmar
   que a alteração cabe no que está autorizado.
2. Carregar **só** as referências do que a alteração toca (tabela abaixo) e
   aplicar «Prevenir».

| A alteração… | Referência |
| --- | --- |
| mexe em saldos, obrigações, prazos, estados, anulações, relatórios | [integridade-financeira](references/classes/integridade-financeira.md) |
| cria ou muda rotas, sessões, papéis, uploads, proxy, imagens | [seguranca-permissoes](references/classes/seguranca-permissoes.md) |
| guarda dados ou ficheiros novos, mexe em `deploy/`, backup ou arranque | [backups-restauro](references/classes/backups-restauro.md) |
| lê para decidir e depois escreve, ou cria registos | [concorrencia-idempotencia](references/classes/concorrencia-idempotencia.md) |
| importa ficheiros ou deteta duplicados | [importacao-deduplicacao](references/classes/importacao-deduplicacao.md) |
| mostra erros, estados vazios ou listas; consulta volumes | [erros-e-falhas-silenciosas](references/classes/erros-e-falhas-silenciosas.md) |
| lê, calcula ou mostra datas, montantes ou quantidades | [datas-moedas-precisao](references/classes/datas-moedas-precisao.md) |
| muda ecrãs | [frontend-acessibilidade](references/classes/frontend-acessibilidade.md) |
| acrescenta ou altera testes, guardas ou CI | [qualidade-dos-testes](references/classes/qualidade-dos-testes.md) |
| arranca contentores, bases ou *stacks* | [ambientes-desenvolvimento](references/classes/ambientes-desenvolvimento.md) |

**Estas referências não decidem regras de negócio.** Trazem técnicas e sinais.
Onde uma direção depende de uma decisão em aberto, está marcada «**Por decidir**».
Uma **regra de negócio ou comportamento novo** sem aprovação registada é pendente,
mesmo sem marca ([antes de começar](references/antes-de-comecar.md)). Corrigir um
defeito para cumprir uma regra já escrita **não** é pendente.

## Seis perguntas antes de dar por pronto

Um módulo novo, financeiro ou não, tende a falhar aqui. Responder às que se aplicam
à alteração:

1. **Repetição:** se a resposta de uma criação se perder e o pedido se repetir,
   quantos registos ficam?
2. **Concorrência:** o que invalida esta operação, e o que acontece se chegar ao
   mesmo tempo?
3. **Entrada:** uma data impossível ou com hora onde se espera um dia, e um byte
   NUL, dão 400? Um montante ambíguo escrito no ecrã (como «1.234») alguma vez é
   reinterpretado em silêncio?
4. **Silêncio:** com a rede cortada ou uma resposta que não é JSON, o ecrã
   distingue erro de «sem dados»? Há alguma linha ou registo perdido sem aviso,
   incluindo por um limite de lista?
5. **Recuperação:** o que passou a ser guardado entra no backup, na verificação
   dos originais e no ensaio de restauro?
6. **Isolamento:** cada rota e cada id aninhado filtram por household?

## Validação orientada à cobertura

A validação é **determinada pela cobertura demonstrada dos critérios de aceitação**,
não pela classe de risco, complexidade do código ou camada técnica.

Para cada critério de aceitação do defeito:

1. Verificar se um teste existente (unitário, de componente, de integração, E2E,
   servidor, browser, etc.) já o demonstra.
2. Se sim: esse critério está coberto. Passar ao próximo.
3. Se todos estão cobertos: validação está completa.
4. Se algum carece de cobertura: adicionar testes apenas para essas lacunas. Não
   repetir testes noutras camadas.

**Exemplo:** Corrigir um cálculo financeiro (R3). Testes de integração já verificam
a correção do cálculo e o seu impacto no livro. Esses testes são suficientes.
Não usar "R3 sempre precisa validação em browser" ou "deve-se correr testes
manuais no servidor". Se um critério como "mensagem de erro visível na UI
quando o cálculo falha" não estiver coberto, adicionar um teste de componente
ou E2E para esse critério apenas.

## Enquanto se trabalha

- Teste a falhar antes da correção; um defeito só fecha com a **sua** reprodução a
  dar «ausente», integrado e com o estado no catálogo (Standard, secção 10).
- Testar: *skill* `home-erp-testing`. Rever: `home-erp-review`, **por outro
  agente**.
- **Validação:** determinar quais critérios carecem de cobertura; executar testes
  apenas para esses (secção 3.0 do Standard).
- Apareceu um defeito que estas referências não preveniam? Seguir
  [aprendizagem contínua](references/aprendizagem.md).
