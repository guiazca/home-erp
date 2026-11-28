# REM-002 — Recorrências, Calendário e Orçamento: relatório

**28/11/2026.** Base `df4d12e`. Escrito antes da integração, que o proprietário autorizou depois ([decisões](decisoes-do-proprietario.md)). **Nada está publicado nem instalado.**
Estado por defeito no
[catálogo](../qa/catalogo-de-defeitos.md#estado-da-remediação); veredictos,
rondas e números nos comentários de cada PR.

## Resultado

| Defeito | PR | Código | Estado |
| --- | --- | --- | --- |
| CON-015 (P1), CON-004, CON-003 | [#57](https://github.com/guiazca/home-erp/pull/57) | `af41d0e` | em branch; revisão `APPROVE WITH NOTES`, QA passa |
| CON-002, CON-009, DOM-001, 002, 003, 005 | [#58](https://github.com/guiazca/home-erp/pull/58) | `9c5d0a2` | em branch; `APPROVE WITH NOTES`, QA passa com ressalvas |
| DOM-004 | [#59](https://github.com/guiazca/home-erp/pull/59) | `63e72a8` | em branch; `APPROVE WITH NOTES`, QA passa com ressalvas |

Os commits posteriores a estes só alteram documentação e o gerador do catálogo.
**Integrar por ordem: #57, #58, #59.**

## Evidência

- Testes de regressão a falhar antes (6, 19 e 7) e a passar depois; os achados da
  revisão e da QA com código tiveram também teste a falhar antes.
- Mutações plantadas e apanhadas: 3, 7 e 5. A do bloqueio da regra só passou a
  ser apanhada com um teste determinístico.
- Em `63e72a8`: CI verde; local, lint, typecheck, unitários (517 API, 107 web, 178
  agente), build, 88 testes de release, integração 378/378 e 17 *smokes*, uma base
  nova por guião. Node 24 local; o CI usa o 22.
- QA com instrumento próprio: os 10 presentes na base e ausentes no candidato;
  browser na 1.ª ronda (a web não mudou depois).

## Confirmação final, nos commits a integrar

**QA** por um agente novo, **sem isolamento de *worktree* e sem nenhuma recusa**,
em `eda8952` (#57, passa), `5bf79d0` (#58, passa com ressalvas) e `70f3546` (#59,
passa com ressalvas), **sem regressão bloqueante**. Browser em `5bf79d0` e
`70f3546`.

**Ressalvas desta QA:** mudar o dia para um já passado, pausar e reativar no mesmo
dia deixa o mês sem cobrança (`5bf79d0` e `70f3546`); uma fatura fora de
`max(tolerância, 10)` dias não substitui a cobrança (observado em `70f3546`).

**Condição da aceitação provisória: cumpre-se** nos quatro cenários (e na mudança
de valor) em `5bf79d0` e `70f3546`: nenhuma cobrança vencida, paga ou descartada,
ligação ou lançamento foi apagado ou alterado, salvo a passagem esperada de
`EXPECTED` a `MISSING` pelas verificações. «Vencida» é a anterior a hoje; a que
vence hoje recebe o valor novo.

**Fora desta QA**, o implementador correu os *smokes*: 17/17 em cada uma das três
árvores, uma base nova por guião (não verificado pela QA).

## Decisões do proprietário

**Tomadas a 28/11/2026:** ver [decisões e aceitações provisórias](decisoes-do-proprietario.md). A lista abaixo é o que foi apresentado.

1. **Aprovar os PR.** O #57 aceita o
   [ADR-0027](../../decisions/ADR-0027-recurring-lock-order.md) (DE-5 e DE-8, sem
   *migration*; a base não impede duplicados escritos fora do serviço).
2. **Interpretações já no código:** a cobrança que vence hoje é preservada ao
   pausar (e recebe um valor novo se a regra não for pausada ou reativada no mesmo
   pedido); mudar para um dia já passado mantém a data antiga no mês corrente
   (também ao mudar a frequência de uma regra mensal ou mais longa; uma semanal ou
   quinzenal não tem «período corrente»); em pausa o vencido fica no calendário e
   no orçamento sem avisos novos; reativar não cria os meses da pausa; com fatura
   por pagar o orçamento compromete o valor da fatura.
3. **Mês corrente sem cobrança:** mudar o dia e depois pausar e reativar; reativar
   depois do vencimento (já na base); de semanal para mensal com o dia novo já
   passado. Recomenda-se tratar à parte, **salvo se, para a D10, isto impedir
   integrar o #58**.

## Limitações

- Não são reparados: cobranças marcadas pagas sem movimento (sem saída pela API),
  buracos anteriores à última cobrança e cobranças apagadas por pausas antigas.
  Nomes antigos com espaços não são normalizados.
- Na 1.ª execução sobre dados da base, a QA viu 65 cobranças recuperadas e 46
  avisos de uma vez. Limite de 520 períodos, com aviso só no registo.
- O calendário e o orçamento leem todo o histórico de faturas de contrato: cerca de
  20 ms com 200 faturas e 170 ms com 2 400. Cresce sem limite inferior.
- Uma cadeia longa de faturas com tolerância larga pode deslocar substituições
  durante meses e esconder a falta de uma fatura.
- **Erro não reproduzido:** a QA viu 4 respostas 500 (`P2028`) em
  `POST /transactions/expense` com 10 pedidos em paralelo e carga alta. 550/550
  posteriores deram 201, na base e no candidato. Causa **não provada**.
- R2.1 continua aberto (só a M43 se aplicava). Do R2.2 ficam CON-001, 005, 006,
  007 e 014.
- Revisor e QA são o mesmo tipo de modelo que o implementador. Recomenda-se
  leitura humana da CON-015 (P1).

## Achados fora do âmbito, para tratar depois

| Achado | Origem |
| --- | --- |
| Cobrança vencida sem fatura sai do comprometido ao passar a «em falta»; a de uma recorrência pausada conta enquanto não for assinalada | desenvolvimento e QA; a primeira parte já na base |
| Fatura fora de `max(tolerância, 10)` dias não substitui a cobrança, que é dada como em falta | QA, já na base |
| Uma receita pode liquidar a cobrança de uma recorrência de despesa | QA, já na base |
| O calendário propõe movimentos já ligados (a API recusa) | QA, já na base |
| Vencida de recorrência pausada não aparece no ecrã de recorrências (aparece no calendário) | QA |
| Renomear uma recorrência para só espaços grava um nome vazio | revisão e QA, já na base |
| A API aceita datas de fatura extremas (ano 0001) | revisão |

## Processo

- Falhas locais iniciais em `compressed-body.spec.ts`: `node_modules` atrasado face
  ao *lockfile*.
- Um commit local levou a palavra-passe fictícia do contentor de testes (o *pipe*
  escondeu a falha do secret scan). Corrigido **antes** do *push*.
- Com a máquina carregada, a revisão teve *timeouts* numa primeira execução; as
  repetições e o CI passaram.
- Na 1.ª ronda, o isolamento do *worktree* recusou **8 comandos: 4 da QA e 4 do
  revisor**, que não os mencionou. Parte do que se seguiu usou outra ferramenta,
  o que as mensagens não indicam. **O processo não é declarado conforme.** Uma
  versão anterior deste relatório dizia o contrário sobre a QA e omitia o revisor.
  [Mensagens originais](recusas-do-isolamento.md).
- A reserva RL-5 não foi precisa: nenhum ficheiro do lote mudou.

## Rollback

`revert` dos PR por ordem inversa. Sem *migrations* nem dependências.

**Verificado a 28/11** pela QA final, arrancando `5bf79d0`, `eda8952` e `df4d12e`
sobre dados escritos por `70f3546` (commits anteriores, não *commits* de
`git revert`): todos arrancam, leem e operam sem 5xx, e o arranque não alterou as
cobranças, regras e alertas semeados, nem os movimentos e lançamentos. **Uma
versão anterior deste texto dizia só que os dados continuavam válidos. Estava
incompleta:**

| Voltar a | Efeito |
| --- | --- |
| `5bf79d0` (reverter só o #59) | Sem perda de dados observada. As verificações voltam a dar como em falta uma cobrança faturada e paga, e o orçamento volta ao comportamento antigo |
| `eda8952` ou `df4d12e` (abaixo do #58) | Além dos efeitos da linha anterior: **reativar uma regra apaga as cobranças vencidas preservadas que ainda estejam `EXPECTED`** (no ensaio, uma já `MISSING` sobreviveu); **mudar o valor apaga a do período corrente mantida após uma mudança de dia** (no ensaio, ainda por vencer), sem a recriar. Não se conhece forma de as recuperar pela aplicação. Volta o previsto fantasma num mês pago |

**Antes de reverter o #58:** cópia de segurança, e não editar nem reativar
recorrências com o código antigo. Não se verificou se voltar a avançar recupera o
que o código antigo apagar.
