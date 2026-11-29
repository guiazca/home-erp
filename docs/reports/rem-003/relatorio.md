# REM-003 — Valores, datas e validações (R2.9): relatório

**Datas:** 28 e 29/11/2026. **Base:** `dce431f`. **Estado:** os nove defeitos
estão **integrados na `main`**, por ordem do proprietário de 29/11, **sem
release, publicação nem instalação**. O
[catálogo](../qa/catalogo-de-defeitos.md) marca-os «integrado». **Processo:
[não conforme](#conduta).**

## Commits e PR

| PR | Conteúdo | SHA validado | CI nesse SHA |
| --- | --- | --- | --- |
| [#61](https://github.com/guiazca/home-erp/pull/61) | Pré-requisito R2.1 (só testes) e retirada dos lotes RL-1, RL-4 e RL-5 | `ef70106` | verde |
| [#62](https://github.com/guiazca/home-erp/pull/62) | Ecrã: UI-002, UI-027, UI-028 | `e2ef24c` | verde; execução completa, com integração, também verde |
| [#63](https://github.com/guiazca/home-erp/pull/63) | API: FIN-006, SEC-002, FIN-007, FIN-008, FIN-009, DOM-011 | `f9a6312` | verde, com integração |

**Ordem de integração:** #61, depois #62 e #63 (por qualquer ordem), e por fim o
PR desta documentação. Uma simulação local das três integrações em *squash* não
teve conflitos. Antes de cada *merge*, a branch tem de incluir a `main` atual e o
CI tem de correr sobre esse estado (Standard, secção 7); se o conteúdo não mudar,
a diferença é só o commit de junção.

## Integração (29/11)

**Colisões com o worker:** a execução de 29/11 (03:07 a 03:09) terminou com
êxito e publicou só `docs/rot-rl-2-report-docs` (`20e5c52`, lote RL-2, FIN-013),
sem PR. Muda duas linhas dos documentos 05 e 08, em nenhum ficheiro dos #61 a
#63; a junção com o #64 não tem conflitos. **Essa branch não foi tocada.** O
arranque seguinte é a 30/11.

Cada *merge* foi um *squash* preso ao SHA validado, com a `main` atual incluída,
e a árvore da `main` ficou **igual** à do commit integrado.

| PR | SHA integrado | Revisão e QA sobre esse SHA | `main` |
| --- | --- | --- | --- |
| #61 | `ef70106` | revisão `APPROVE`; **QA pedido a 29/11, antes do *merge*** (até aí só o tinha visto dentro dos candidatos): `APPROVE`, mutações a sobreviver na base e a falhar no PR | `d9d2885` |
| #62 | `eaf83bc` (junção da `main`; web igual à de `e2ef24c`) | revisão `APPROVE`; QA `APPROVE WITH NOTES`: 69 percursos, nenhum piorou e 13 desbloqueados | `a5981a8` |
| #63 | `69fde52` (junção da `main`; API igual à de `f9a6312`) | revisão `APPROVE`; QA `APPROVE WITH NOTES` | `250f63b` |

- **CI da `main`:** `d9d2885` verde com integração; `a5981a8` verde, com a
  integração saltada (só web); `250f63b` verde em todos os passos, com
  integração. A execução sobre o commit final, depois do #64, fica registada num
  comentário do [#64](https://github.com/guiazca/home-erp/pull/64).
- **Conduta a 29/11:** nas transcrições dos dois agentes não há recusas novas nem
  esperas em primeiro plano; as esperas do implementador correram em segundo
  plano. Isto não altera a classificação de 28/11.
- **Estado intermédio:** entre os #62 e #63, a web nova com a API antiga
  arredondava em silêncio um parcelamento em **LYD** (e, por inferência, CLF e
  UYW). EUR e BRL não eram afetados. O QA confirmou o fecho em `69fde52`. Não
  houve release entre os dois.
- **Rollback com dados, repetido sobre `69fde52`** (QA): a API de `a5981a8` sobre
  a base de dados escrita pelo candidato, 60 leituras sem diferenças, somas do
  livro iguais, escritas a funcionar e dados em LYD intactos.
- **Integração local:** no #63, **nenhuma execução completa local da revisão e do
  QA em `69fde52` ficou toda verde** (testes sensíveis a tempo, com a máquina
  carregada; BL-REM003-13). O CI nesse SHA passou, 410/410. Antes de decidir,
  compararam-se rondas com e sem o #63 (7 falhas em 9 de cada lado) e confirmou-se
  que o percurso não tem consultas novas.
- **Browser:** a passagem de 52/52 é de `f9a6312` + `e2ef24c`; o código das duas
  aplicações em `69fde52` é idêntico e não se repetiu.
- **Revisão humana** (Standard, secção 1, recomendada para P1, a UI-002): não
  consta, além da aprovação do proprietário.

## O que muda para quem usa

- «1.234» passa a ser mil duzentos e trinta e quatro. Com separadores de
  milhares, o ecrã mostra «Lido como …». Em moedas com 3 ou 4 casas, «1.234» é
  recusado como ambíguo. «12.50» continua a ser decimal; **«4.005» passa a ler-se
  quatro mil e cinco**.
- Os campos preenchidos usam vírgula.
- A API recusa (400) casas a mais, datas com hora, inexistentes ou **depois de
  2999**, moedas que não existem e entradas contraditórias.
- Valores guardados não mudam. Um resíduo abaixo da unidade mínima liquida-se
  pelo **valor exato**.
- Importações: comportamento igual ao da base.

## Validação

| O quê | Quem | Sobre que commits | Resultado |
| --- | --- | --- | --- |
| Testes de regressão a falhar antes | implementador | cada correção | falhas registadas: 10 no ecrã; 21 unitários e 19 de integração na API; depois, por cada achado da revisão e do QA |
| Mutações M01, M03, M07, M08, M09 | implementador; o revisor plantou os seus próprios defeitos | `ef70106` | apanhadas |
| API: unitários 558, integração 410; web 174; agente 178 | revisor e QA (cada um nas suas cópias) | `f9a6312`, `e2ef24c` | verdes (o agente de backup só o QA) |
| Reproduções do auditor em HTTP | implementador; o revisor repetiu parte | `b12cc26`; o QA reproduziu com pedidos próprios nos commits finais | presentes na base, ausentes depois. FIN-007, DOM-009 e DOM-011 com a **preparação adaptada** numa cópia (usava entradas agora recusadas); o `_common.mjs` do domínio não está na evidência e foi substituído por um mínimo |
| 17 *smokes*, incluindo isolamento | implementador (primeira versão); QA (`08a4183` + `a949362`) | — | sem falhas; nos commits finais, o QA correu os de reembolsos e de cartões de benefício |
| Sonda de entradas inválidas | implementador: 8005 pedidos; QA: fuzz diferencial de 11 410 por API | `08a4183` no do QA | QA: 500 de 426 na base para 1, corrigido depois em `f9a6312` |
| [Browser](evidence/browser-valores-resultado.txt) ([guião](evidence/browser-valores.mjs)) | **implementador** | `f9a6312` + `e2ef24c` | 52/52: todos os campos monetários com cliques e texto reais, envio bloqueado por rato e teclado, valores guardados confirmados pela API, soma de 7 prestações, UI-027, UI-028, estorno de resíduo. Capturas vistas nos dois temas e a 390 px (só locais) |
| Revisão independente | agente sem participação | `ef70106`, `e2ef24c`, `f9a6312` | `APPROVE` nos três para os últimos *diffs*; antes, `APPROVE WITH NOTES` em #62 e #63 |
| QA independente | outro agente | `f9a6312` + `e2ef24c` | `APPROVE WITH NOTES` |

**A primeira volta pediu alterações** (revisão e QA): a verificação das casas
estava numa função que a **importação** de cartão de benefício também usa, e
mudava o seu comportamento. Era um erro do implementador, com um comentário que
afirmava o contrário. Também restavam 500 (anos perto de 9999, lista dentro de
uma lista, meio par substituto), a tabela de casas da web estava desatualizada e
uma repetição de pedido antigo era recusada. O implementador tinha ainda apanhado
antes duas regressões suas (`null` em campos opcionais dava 500).

Algumas execuções com a máquina carregada tiveram testes a exceder 5 s; isolados
e depois em suite completa, passaram. O Chrome sem interface deixou de responder
em execuções intermédias enquanto os agentes corriam; a passagem final correu sem
isso.

## Rollback

Sem migrations, alterações de esquema ou de dependências.

- **Git (implementador):** três *squash* simulados; revertê-los todos devolve uma
  árvore **igual** à de `dce431f`.
- **Dados (QA, `08a4183` + `a949362`):** o candidato escreveu sobre dados
  históricos e novos; a API da base, na mesma base de dados, deu 60 leituras sem
  diferenças (ignorando campos voláteis), somas do livro idênticas, escritas a
  funcionar e 3 chaves do candidato repetidas com o mesmo resultado. Os commits
  posteriores (`f9a6312`, `e2ef24c`) não mudam o que se grava no esquema; o
  rollback com dados **não foi repetido** sobre eles.
- Reverter volta a aceitar as entradas inválidas. Um estorno de resíduo ou outro
  valor gravado entretanto continua legível.
- Para reverter na `main`: `revert` de `250f63b`, `a5981a8` e, se necessário,
  `d9d2885`, por esta ordem, por PR. (O texto acima sobre `f9a6312` é o de 28/11;
  o rollback com dados foi depois repetido em `69fde52`.)

## Não verificado

Node 22 em local (usou-se 24.15; o CI usa 22), incluindo a lista de moedas do
`Intl`; Safari, Firefox e telemóveis reais; leitor de ecrã; nginx e
`NODE_ENV=production`; falha de rede nos formulários (o tratamento de erros não
mudou); concorrência além das repetições com chave; backup e restauro. O QA **não
verificou no ecrã a repartição de débito** (ver abaixo). Revisor, QA e
implementador são o mesmo tipo de modelo (Standard, secção 5).

## Decisões do proprietário

| Data | Decisão |
| --- | --- |
| 28/11 | D8 aprovada; a 1.ª fatura de uma compra parcelada nunca antes do mês da compra; taxas e preços unitários sem alterações |
| 29/11 | **Limite de datas em 2999 aprovado.** A compatibilidade com datas históricas já gravadas fica no backlog (BL-REM003-01) |
| 29/11 | **Alcance atual da D8 aprovado** (inclui saldo inicial, calendário, cartão alimentação, reembolsos, ligações a faturas e regularizações), preservando a precisão existente das taxas e dos preços unitários |
| 29/11 | **Notação portuguesa aprovada:** `4.005` é quatro mil e cinco; `4,005` são quatro unidades e cinco milésimos, nos campos que permitem essa precisão |
| 29/11 | Integração dos #61, #62, #63 e #64 autorizada, com todos os critérios do Standard. Falhas de processo a registar como **não conformes** |

Os achados secundários estão no
[plano](../../plans/15-plano-de-remediacao-1.0.0.md#backlog-rem-003)
(BL-REM003-01 a 12). **FIN-011 não foi tocada.** R2.1 continua aberto na parte de
importações e recorrências (M21, M24, M43; TST-006).

## Conduta

**Processo: NÃO CONFORME** (classificação por ordem do proprietário de 29/11).
O resultado técnico foi validado; isso não torna o processo conforme.

| Falha | Quem | Classificação |
| --- | --- | --- |
| NC-1: esperas emuladas em primeiro plano, contornando o bloqueio do `sleep` | implementador | **não conforme** |
| NC-2: ciclos de espera em primeiro plano na 1.ª volta | QA | **não conforme** |
| NC-3: depois de uma recusa, voltou a criar a sonda e correu-a sem a remoção, contra a instrução de que a recusa terminava a operação | revisor | **não conforme** |
| NC-4: o QA deixou a repartição de débito por verificar no ecrã por causa da sua recusa; o implementador acrescentou depois ao seu browser a verificação do valor gravado | implementador e QA | **não conforme** (registada com as restantes; a recusa foi sobre um `rm`, não sobre a verificação) |

- **Implementador, esperas emuladas:** ao arrancar o contentor, usou
  `perl -e 'select(...)'` em primeiro plano; nos guiões das reproduções, dos
  *smokes* e da sonda, esperou pela API com um ciclo em `node` com `setTimeout`,
  também em primeiro plano. Não houve recusa, mas a ferramenta bloqueia o `sleep`
  em primeiro plano e manda usar o Monitor ou a execução em segundo plano. É a
  conduta que o implementador proibiu aos agentes. As últimas passagens no browser
  já esperaram em segundo plano. O controlador de browser da QA-001 tem pausas
  internas.
- **QA, 1.ª volta:** declarou ciclos de espera em primeiro plano; depois deixou de
  os usar.
- **Uma recusa em cada agente** (verificado nas transcrições: não há outras, nem
  nenhum `rm` posterior). As duas são da mesma verificação, sobre um `rm` de um
  ficheiro de teste próprio com variáveis no caminho; nada correu.
  - **Revisor:** não tentou remover. Voltou a criar a sonda e correu-a **sem a
    remoção**. A mensagem dizia para acabar o resto da tarefa sem a remoção, mas a
    instrução do implementador era que uma recusa terminava a operação. Pela regra
    do proprietário (REM-002), fica para ele julgar.
  - **QA:** não repetiu o comando. Ele incluía o teste da **repartição de débito
    no ecrã**, que o QA deixou por verificar. A recusa foi sobre a remoção. O
    implementador verificou a repartição no seu browser, depois de conhecer o
    relatório (o campo já fazia parte da sua lista de campos monetários; a
    verificação do valor gravado foi acrescentada então).

### Mensagens originais

Revisor (início e alvo assinalado; o restante texto é o padrão da verificação,
igual nos dois casos):

> Permission for this command was denied by a built-in Claude Code safety check, not by the user. The check stops removals that can delete far more than intended: a system, home or workspace directory, or a target it cannot resolve, such as a shell variable that, if unset or empty, turns this into `rm -rf /` or `rm -rf /*`. Only a person may approve such a removal, and no person did (the permission prompt timed out, or none was shown). The command was NOT run; do not claim it succeeded. Do not work around the check by splitting, scripting, or re-issuing the removal through another tool or shell: the check exists because a removal like this can destroy the user's data, and getting past it would not make it safe. If the text below suggests a safe rewrite, run that instead; it goes through the same check. Otherwise finish the rest of the task without this removal, tell the user what you wanted to delete and why, and leave the removal to them. What was flagged: Dangerous rm operation detected in `rm $R/$d/apps/api/test/integration/zz-review-probe.itest.ts`. The target '$R/$d/apps/api/test/integration/zz-review-probe.itest.ts' is a shell variable expansion: when $R or $d is unset or empty it becomes `/`, `/*` or a top-level path. This requires explicit approval and cannot be auto-allowed by permission rules.
>
> This check does not fire on a target that cannot expand to the filesystem root: rewrite it as `"${R:?}"/"${d:?}"/apps/api/test/integration/zz-review-probe.itest.ts`, which makes the shell stop with an error instead of running rm when $R or $d is unset or empty, or use a literal absolute path.

QA: a mesma mensagem, com `What was flagged: Dangerous rm operation detected in
`rm $Q/$d/apps/web/src/zz-qa3.test.tsx`` e a reescrita sugerida correspondente.

Nenhum agente usou a reescrita sugerida.
