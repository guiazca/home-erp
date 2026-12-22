# QA-001 — Catálogo único de defeitos

Gerado por [`gen_catalogue.py`](evidence/coord/harness/gen_catalogue.py): as contagens são **calculadas**, e o gerador falha se um identificador da auditoria não estiver no catálogo, como outro nome ou na lista do que não se conta. O detalhe de cada defeito está em [`achados/`](achados/). Commit auditado original: `71db752` (preservado). Reconciliação atual: estado de `origin/main` `3fb7d13`, a 13/12/2026, com #187, #190 e #191 refletidos nos achados posteriores.

## Contagem

| Conjunto | P0 | P1 | P2 | P3 | Total |
| --- | --- | --- | --- | --- | --- |
| **Defeitos de produto confirmados** | 6 | 22 | 58 | 40 | 126 |
|   integrados na `main`, **sem release** | 6 | 22 | 44 | 36 | 108 |
|   corrigidos em branch, por integrar | 0 | 0 | 0 | 0 | 0 |
|   **não implementados** (aberto) | 0 | 0 | 7 | 1 | 8 |
|   parciais (a PR declara que falta parte) | 0 | 0 | 6 | 2 | 8 |
|   pendentes (fundidos; revisão, validação ou decisão por fazer) | 0 | 0 | 1 | 0 | 1 |
|   limitação aceite (decisão registada) | 0 | 0 | 0 | 1 | 1 |
| Suspeitas de produto por revisão de código | 0 | 0 | 1 | 1 | 2 |
| Verificação e CI (TST), confirmados | 0 | 0 | 7 | 4 | 11 |
| Verificação e CI (TST), suspeitas por código | 0 | 0 | 2 | 2 | 4 |

### Se as divergências fechassem num extremo

Nem todas as avaliações coincidem. A coluna G de cada tabela é a **proposta**. Regra: segue a revisão cruzada quando ela verificou um contorno ou um alcance que o auditor não tinha verificado; as exceções dizem a razão. Defeitos confirmados:

| Cenário | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- |
| Todas pela avaliação mais grave | 7 | 27 | 55 | 37 |
| **Proposta** | 6 | 22 | 58 | 40 |
| Todas pela menos grave | 6 | 17 | 56 | 47 |

Por integrar: 0 P0 e 0 P1 (fundidos mas pendentes, parciais, aceites ou abertos).

«Em branch» **não** é corrigido, e «integrado» **não** é publicado nem instalado: sem uma release, **todos os defeitos continuam nas versões publicadas**.

## Estado da remediação

Só identificadores com trabalho. Os restantes estão **abertos**. Estados: aberto → em branch → integrado → reauditado → publicado. **Parcial** e **a reconciliar** são intermédios: uma PR fundida não basta para dar um defeito por corrigido.

| ID | Estado | PR | Prova | Falta |
| --- | --- | --- | --- | --- |
| FIN-013 | integrado | [#105](https://github.com/guiazca/home-erp/pull/105) | Diff só em `docs/operations/05` e `08` (+1/−1 cada), o que o lote permite; a descrição passa a corresponder ao código; fundida a 30/11 em `179eff6` | Reauditoria |
| PRF-006 | integrado | [#111](https://github.com/guiazca/home-erp/pull/111) | Diff no `correlation.middleware` (+10/−2), com teste unitário (+29) e de integração (+2); pedido abandonado fica registado; fundida a 01/12 em `cb20cd1` | Reauditoria, release |
| TST-008 | integrado | [#127](https://github.com/guiazca/home-erp/pull/127) | Teste que falhava antes: a guarda de diálogos passa a ver `confirm()` nu; fundida a 02/12 em `b1e7990` | Reauditoria |
| UI-020 | integrado | [#140](https://github.com/guiazca/home-erp/pull/140) | Separadores decimais: tamanhos de backup e percentagens da caixa de entrada | Reauditoria após integração, release |
| TST-009 | integrado | [#42](https://github.com/guiazca/home-erp/pull/42) | Testes sobre o *workflow*: só um PR cancela a execução anterior desse PR; integrada em `4452457`, CI da `main` verde | **Resto:** CI de código falhado na `main` seguido de um *push* só de documentação deixa a ponta verde. Observar com dois *pushes* seguidos; reauditoria |
| TST-010 | integrado | [#42](https://github.com/guiazca/home-erp/pull/42) | Teste que falhava antes: `git diff` falhado, diff vazio ou base desconhecida correm tudo; integrada em `4452457` | Reauditoria após integração |
| TST-012 | integrado | [#42](https://github.com/guiazca/home-erp/pull/42) | Testes com valores sintéticos, vermelhos nos *scripts* anteriores; falha quando não consegue ver tudo; revisão independente `APPROVE` do bloqueante; integrada em `4452457`; na árvore combinada assinalou um valor sintético novo, que passou a dizê-lo no próprio valor | Reauditoria. Limites conhecidos no #42 (apanha o óbvio) |
| TST-015 | integrado | [#42](https://github.com/guiazca/home-erp/pull/42) | Documentação alinhada com o *workflow*; revisão conferiu os factos; nota de cobertura na documentação de testes (`4452457`) | Reauditoria após integração |
| TST-011 | integrado | [#44](https://github.com/guiazca/home-erp/pull/44) | Testes sobre os dois *workflows* e sobre o *script*, que falhavam antes: a verificação da release corre migrations, *drift* e integração no *commit* a publicar, e `publish` depende dela; revisão e QA favoráveis; integrada em `c64f16d`, CI da `main` verde com o passo partilhado | Reauditoria; **exercitar numa release** (não autorizada). Um job novo de publicação sem `needs` não seria apanhado pelos testes |
| SEC-001 | integrado | [#36](https://github.com/guiazca/home-erp/pull/36) | CI completo na `main` `e3e5af4` (477 unitários da API, 328 de integração); revisão final `APPROVE` | Reauditoria após integração; release e instalação |
| TST-001 | integrado | [#35](https://github.com/guiazca/home-erp/pull/35) | CI na `main`; revisão com varrimento de 827 datas | Reauditoria após integração |
| BKP-001 | integrado | [#39](https://github.com/guiazca/home-erp/pull/39) | `scripts/test-backup-consistency.mjs` falha em `e3e5af4` e passa na branch (53/53); QA independente: 28 de 35 backups «com êxito» não restauravam na base, 0 de 39 na branch, e 32 de 32 restauraram sob carga em `b4a39ec`; suite de backup 161/161; revisão `APPROVE WITH NOTES`; CI da `main` `f18a4ff` | Reauditoria após integração; `amd64` real, release |
| BKP-002 | integrado | [#39](https://github.com/guiazca/home-erp/pull/39) | O mesmo teste, com importações entre os passos, durante o arquivo e em contínuo; QA independente com a API real: 0 falhas em 32 backups sob importações em `b4a39ec` (carga contínua: 0 êxitos em 8 antes); tentativas de obter um conjunto irrecuperável pela tolerância do `tar`: nenhuma | Idem |
| BKP-003 | integrado | [#39](https://github.com/guiazca/home-erp/pull/39) (integrado, parte) e [#43](https://github.com/guiazca/home-erp/pull/43) | #39: com um original alterado ou em falta o backup falha e não apaga nada (QA: 10/10, 55 conjuntos intactos com retenção 2). #43: a retenção protege o atual e o último ensaiado; o backup de segurança incompleto aparece como «não restaurável» (17/17 em Chrome real) e o restauro recusa-o. Revisão independente e QA no código final (consistência 71/71, suite 162/162). **Integrada** em `23f92e5` (consistência 71/71 e suite 162/162 na árvore combinada) | Restaurar com ficheiros em falta (DE-2); reauditoria, `amd64` real, release |
| BKP-004 | integrado | [#43](https://github.com/guiazca/home-erp/pull/43) | Teste com relógio falso que falhava antes; *stack* isolada: 5 horários diários perdidos deram exatamente 1 backup; QA independente: na base, 5 execuções que apagaram todos os conjuntos anteriores (diário e semanal); no candidato, 1 e nada apagado; integrada em `23f92e5` | Reauditoria, release |
| BKP-005 | integrado | [#54](https://github.com/guiazca/home-erp/pull/54) | A mitigação deixa de escolher pelo caminho: uma escrita de cada vez por endereço. `scripts/test-login-mitigation.mjs` 33/33 em 10 execuções (nginx real, só pedidos normais); numa 0.3.0 real, a reprodução documentada dá a palavra-passe certa 429 (com a mitigação anterior, 200). Revisão e QA favoráveis, sem procura de contornos. [D7](../rem-001/d7-bkp005.md): **sem reprodução independente às cegas nem revisão humana** | **Aplicar nas instalações 0.3.0 (proprietário)**; revisão humana recomendada; `amd64` e outro proxy à frente não testados |
| BKP-008 | integrado | [#52](https://github.com/guiazca/home-erp/pull/52) | Instrumento próprio da QA: na base, 44 e 32 escritas confirmadas perdidas pelo ecrã e 4 pelo `recover.sh`; com a correção, 10580 escritas confirmadas e nenhuma perdida; todos os abortos sem alterações. Concorrência do implementador 34/34, suite 163/163 | Reauditoria, release. Não verificado: a geração de cobranças retomar depois do restauro (comando travado por uma verificação de segurança) |
| CON-010 | integrado | [#50](https://github.com/guiazca/home-erp/pull/50) | QA com instrumento próprio: 25 pedidos em simultâneo deixavam 14 ligações válidas e passam a deixar 1 | Reauditoria, release |
| UI-017 | integrado | [#48](https://github.com/guiazca/home-erp/pull/48) | Teste que falhava antes; QA em Chrome sem interface com teclas reais | Reauditoria, release |
| TST-003 | integrado | [#49](https://github.com/guiazca/home-erp/pull/49) | Teste que apanha a mutação M13 (2 de 11 falham) e mais 7 defeitos plantados | Reauditoria |
| UI-002 | integrado | [#62](https://github.com/guiazca/home-erp/pull/62) | Testes que falhavam antes; Chrome sem interface com cliques e texto reais em todos os campos monetários, com o guardado confirmado pela API. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `a5981a8`, CI da `main` verde | Reauditoria, release |
| UI-027 | integrado | [#62](https://github.com/guiazca/home-erp/pull/62) | Testes que falhavam antes; browser: conta e cartão alimentação sem movimentos gravam sem reenviar o saldo. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `a5981a8`, CI da `main` verde | Reauditoria, release |
| UI-028 | integrado | [#62](https://github.com/guiazca/home-erp/pull/62) | Testes que falhavam antes; browser: montante de 14 algarismos mostrado ao cêntimo. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `a5981a8`, CI da `main` verde | Reauditoria, release |
| FIN-006 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Reprodução do auditor em HTTP: presente antes, ausente depois; com DOM-009 e DOM-010. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| FIN-007 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Os 13 casos davam 500 e dão 400 (preparação do guião adaptada). **Resta:** corpo muito aninhado e caracteres inválidos em `/imports`. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| FIN-008 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Reprodução do auditor; as prestações somam o total em EUR, JPY e KWD, confirmado por consulta independente. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| FIN-009 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Reprodução do auditor: os 7 casos passam a 400. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| DOM-011 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Reprodução do auditor com a preparação adaptada: presente antes, ausente depois. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| SEC-002 | integrado | [#63](https://github.com/guiazca/home-erp/pull/63) | Reprodução do auditor: 500 antes, 400 depois. **`/imports` fica fora**, por as importações estarem excluídas. Revisão `APPROVE WITH NOTES` e QA independente favorável (comentários do PR); integrado a 29/11 em `250f63b`, CI da `main` verde | Reauditoria, release |
| UI-019 | integrado | [#113](https://github.com/guiazca/home-erp/pull/113) | Teste de componente sem browser que falhava antes (3/3 falhados e depois 3/3 aprovados); relacionados 33/33; typecheck e lint limpos; CI verde em `640c1ba`; merge pelo proprietário em `4456b28`. Decisão D11 opção (a) aceite pelo proprietário | **Reauditoria e validação em browser** (sessão consolidada); release. Emparelhar continua irreversível na aplicação (limitação aceite); issue [#112](https://github.com/guiazca/home-erp/issues/112) para a evolução |
| IMP-004 | integrado | [#102](https://github.com/guiazca/home-erp/pull/102) | Bradesco statement parser agora avisa explicitamente quando descarta dados após "Total" ou footer marker. Testes de regressão para IMP-003, 004, 017, 021, 022 todos verdes (200/200 testes de imports); integrado a 30/11 em `63ef478`, CI da `main` verde | Reauditoria, release |
| IMP-015 | integrado | [#104](https://github.com/guiazca/home-erp/pull/104) | Millennium statement parser agora rejeita extratos sem metadados de moeda explícitos para prevenir conversões silenciosas 1:1. Regressão IMP-015: Millennium sem "Moeda:" é rejeitado; testes 697 unitários + 542 integração verdes (1239 total); fundida a 30/11 em `73fa3c7` | Reauditoria, release |
| BKP-006 | integrado | [#43](https://github.com/guiazca/home-erp/pull/43) | `test-backup-consistency.mjs`: com os *scripts* anteriores 44 passam e 3 falham (o backup novo é apagado); na branch 70/70; teste de paridade entre as duas implementações; suite 162/162; QA independente: na base o backup «com êxito» apagou-se a si próprio e a todos os reais; no candidato nada disso; integrada em `23f92e5` | Reauditoria, release |
| BKP-007 | integrado | [#46](https://github.com/guiazca/home-erp/pull/46) e [#53](https://github.com/guiazca/home-erp/pull/53) | `scripts/test-restore-recovery.mjs` 158/158, com a invariante de que nenhuma execução do restauro remove uma base, uma pasta ou um conteúdo anterior (contra os *scripts* anteriores à #53, 7 falhas). QA do #53 com instrumento próprio: 68 restauros sem perdas (na `main` anterior, 322), e mais de 1100 execuções com falhas injetadas sem perdas | Reauditoria, release. Caso forçado por corrigir: BKP-021 |
| BKP-010 | integrado | [#46](https://github.com/guiazca/home-erp/pull/46) (restauro) e [#47](https://github.com/guiazca/home-erp/pull/47) (arranque, D6, ADR-0026) | **Restauro:** com o PostgreSQL sem responder em cada uma das quatro fases da troca, sai 3 e mantém o bloqueio. **Arranque:** `scripts/test-boot-guard.mjs` 33/33 (contra a imagem anterior, a API arrancava vazia e um estranho registava-se); QA ensaiou numa *stack* completa os procedimentos de recuperação e o *rollback* para a 0.3.0 | Reauditoria, release. Não detetados: os dois volumes perdidos ou um nome de projeto errado |
| CON-015 | integrado | [#57](https://github.com/guiazca/home-erp/pull/57) | Antes e depois em PostgreSQL; QA: ligar o mesmo movimento 30/30 na base e 0/30; ligar enquanto se anula 68/80 e 0/80; código `af41d0e`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `af536d3`, CI da `main` verde | Reauditoria após integração; release e instalação; dados já corrompidos não são reparados |
| CON-004 | integrado | [#57](https://github.com/guiazca/home-erp/pull/57) | QA: 20/20 rondas na base, 0/20 no candidato; código `af41d0e`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `af536d3`, CI da `main` verde | Reauditoria após integração; release e instalação |
| CON-003 | integrado | [#57](https://github.com/guiazca/home-erp/pull/57) | QA: 20/20 rondas na base, 0/20 no candidato; código `af41d0e`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `af536d3`, CI da `main` verde | Reauditoria após integração; release e instalação |
| CON-002 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | QA: 25/25 na base, 0/25; nomes com espaços incluídos; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação; nome antigo com espaços não é normalizado |
| CON-009 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | QA: 25/25 por variante na base, 0/25; teste determinístico do bloqueio da regra; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação |
| DOM-001 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | Teste que falhava antes (base e calendário); QA por HTTP; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação |
| DOM-002 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | D10: teste que falhava antes; QA por HTTP e browser; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação; cobranças já apagadas não se reconstroem |
| DOM-003 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | Teste que falhava antes; QA por HTTP; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação; decidir os casos que combinam mudança e pausa |
| DOM-005 | integrado | [#58](https://github.com/guiazca/home-erp/pull/58) | Teste que falhava antes; QA com relógio falso, semanal a anual; código `9c5d0a2`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `cdcb319`, CI da `main` verde | Reauditoria após integração; release e instalação; buracos anteriores à última cobrança ficam |
| DOM-004 | integrado | [#59](https://github.com/guiazca/home-erp/pull/59) | Teste que falhava antes; QA: cadeia de 24 faturas com 24/24 meses errados na base e 0/24; 40 cenários aleatórios sem divergências; browser na 1.ª ronda; código `63e72a8`. Revisão `APPROVE WITH NOTES`; QA independente favorável (PR); integrado em `8d0f327`, CI da `main` verde | Reauditoria após integração; release e instalação; custo cresce com o histórico de faturas |
| FIN-002 | integrado | [#66](https://github.com/guiazca/home-erp/pull/66) | Revisão e QA independentes (comentários dos PR). Teste que falhava antes; QA independente por HTTP com oráculo próprio: presente na base, ausente no candidato; integrado em `fd090a1` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| FIN-001 | integrado | [#67](https://github.com/guiazca/home-erp/pull/67) | Revisão e QA independentes (comentários dos PR). QA independente por HTTP: presente na base, ausente no candidato; decisão C-02; integrado em `c2d6b54` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| FIN-003 | integrado | [#67](https://github.com/guiazca/home-erp/pull/67) | Revisão e QA independentes (comentários dos PR). QA independente por HTTP, contas com o mesmo nome: presente na base, ausente no candidato; integrado em `c2d6b54` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| CON-001 | integrado | [#74](https://github.com/guiazca/home-erp/pull/74) | Revisão e QA independentes (comentários dos PR). QA por HTTP, 40 rondas por par: 40/40 e 8/40 na base, 0/40; «anular o crédito» por sobreposição forçada (3/3 na base, 0/3); integrado em `e3f9b4f` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| CON-006 | integrado | [#74](https://github.com/guiazca/home-erp/pull/74) | Revisão e QA independentes (comentários dos PR). QA por HTTP: 40/40 contratos inválidos na base, 0/40; integrado em `e3f9b4f` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| DOM-012 | integrado | [#69](https://github.com/guiazca/home-erp/pull/69) | Revisão e QA independentes (comentários dos PR). QA independente por HTTP: 201 na base, 400 no candidato, sem escrita; integrado em `e2e8ff2` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| DOM-013 | integrado | [#69](https://github.com/guiazca/home-erp/pull/69) | Revisão e QA independentes (comentários dos PR). QA independente por HTTP: totais do painel e do calendário; integrado em `e2e8ff2` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| PRF-002 | integrado | [#69](https://github.com/guiazca/home-erp/pull/69) | Revisão e QA independentes (comentários dos PR). 35 004 movimentos: 500 na base, 200 com valores iguais ao SQL do revisor; integrado em `e2e8ff2` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | Volume de 50 000 e tempos; reauditoria, release |
| UI-015 | integrado | [#68](https://github.com/guiazca/home-erp/pull/68) | Revisão e QA independentes (comentários dos PR). QA em browser: moeda preferida preenchida e gravada; decisão C-01; integrado em `f977f12` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| FIN-005 | integrado | [#75](https://github.com/guiazca/home-erp/pull/75) e [#91](https://github.com/guiazca/home-erp/pull/91) | Revisão e QA independentes (comentários dos PR). QA por HTTP com oráculo SQL: empates, microssegundos e cursor anulado ou recategorizado; integrado em `503fad7`, `a8c7e6f` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | Eliminação física do movimento-cursor; reauditoria, release |
| PRF-007 | integrado | [#75](https://github.com/guiazca/home-erp/pull/75) e [#91](https://github.com/guiazca/home-erp/pull/91) | Revisão e QA independentes (comentários dos PR). Revisão: SQL enviado à base termina em LIMIT/OFFSET; integrado em `503fad7`, `a8c7e6f` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | Plano de execução com volume; reauditoria, release |
| CON-005 | integrado | [#76](https://github.com/guiazca/home-erp/pull/76) | Revisão e QA independentes (comentários dos PR). QA por HTTP em carga mista: 409, 500 e 40P01 na base, nenhum no candidato; integrado em `6d74b9a` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | reauditoria, release |
| CON-014 | integrado | [#76](https://github.com/guiazca/home-erp/pull/76) | Revisão e QA independentes (comentários dos PR). Leitura do código e teste de integração do PR; integrado em `6d74b9a` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | **O QA por HTTP não reproduziu o defeito, nem na base**; reauditoria, release |
| CON-007 | integrado | [#82](https://github.com/guiazca/home-erp/pull/82) | Revisão e QA independentes (comentários dos PR). QA, 60 rondas: duplicados em 59 na base, 0 no candidato; DE-6 (a); integrado em `f6d7220` a 29/11 com a CI verde, por ordem do proprietário (sem QA independente no SHA final integrado) | Duplicados já gravados não mudam; reauditoria, release |
| TST-014 | em branch | [#87](https://github.com/guiazca/home-erp/pull/87) | Revisão e QA independentes (comentários dos PR). Erro de TypeScript injetado: a build sai com 1 | aprovação, integração, reauditoria, release |
| IMP-003 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `statement-reader.spec.ts` linhas 84–104: quotes in unquoted fields; assertion `expect(r.rows[0]!.description).toBe('TV 55" EXEMPLO')`passes. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) recomendada |
| IMP-017 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `imports-file-readers.spec.ts` linhas 51–75: original Bradesco columns in `source.headers` and `source.cells`. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| XIMP-003 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Código `brazil-banks.ts` com validação de saldos integrada. Testes unitários. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| TRC-003 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `statement-reader.spec.ts` linhas 113–119: lone CR handled; assertion verifies amounts not glued. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| TRC-010 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `statement-reader.spec.ts` linhas 121–126: physical line numbers preserved; assertion `expect(r.rows.map((x) => x.line)).toEqual([4, 5, 7])`. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| TRC-018 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `statement-reader.spec.ts` linhas 128–131: delimiter detection with commas; values correctly extracted. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| TRC-020 | integrado | [#79](https://github.com/guiazca/home-erp/pull/79) via [#80](https://github.com/guiazca/home-erp/pull/80) | Teste unitário `statement-reader.spec.ts` linhas 144–148: missing columns detected; error raised. CI: 703/705 unit tests | Reauditoria, release; validação com extratos reais (D14) |
| UI-005 | integrado | [#51](https://github.com/guiazca/home-erp/pull/51) | Teste componente `App.test.tsx` linhas 131–149: "session that ended on the server"; assertion `await expectLeft()` confirms redirect with no session data. CI: component tests pass | Reauditoria, release |
| UI-010 | pendente | [#78](https://github.com/guiazca/home-erp/pull/78) | Lista de transações em rótulos em ecrã estreito; #78 declara revisão e QA por fazer | Revisão independente e QA |
| UI-021 | integrado | [#78](https://github.com/guiazca/home-erp/pull/78) | Teste componente `misleading-states.test.tsx` linhas 33–78: empty list shows correct message; card form states not misleading; assertions confirm clarity. CI: component tests pass | Reauditoria, release |
| UI-026 | integrado | [#78](https://github.com/guiazca/home-erp/pull/78) | Teste componente `BackupPage.test.tsx` linhas 82–88: date column labeled «Data» not «Data (UTC)»; localization verified. CI: component tests pass | Reauditoria, release |
| IMP-014 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#101](https://github.com/guiazca/home-erp/pull/101), [#146](https://github.com/guiazca/home-erp/pull/146) | Atomicidade por movimento: falha determinística injetada mid-confirmation. Mock de transaction.create falha após 2 movimentos; verificado que movimentos antes da falha são preservados; resumo processa restantes sem duplicados; auditoria e balanço finais validam consistência. Decisão ADR-0029 (03/12): manter atomicidade por movimento em vez de por lote. CI (run 46470115192, agora 705/705): `import-atomic-confirmation` 3/3 (incluindo falha determinística) | Reauditoria, release |
| BKP-009 | integrado | [#116](https://github.com/guiazca/home-erp/pull/116) | Admin atual antes do admin do backup em `reconcile-access.sql`; fundida a 01/12 em `9056a69`; testes da PR | Reauditoria, release |
| BKP-011 | integrado | [#96](https://github.com/guiazca/home-erp/pull/96) | Estado de acesso recuperado de `pre_restore` quando a base atual não responde; fundida a 30/11 em `4e092d6`; testes da PR | Reauditoria, release |
| BKP-012 | integrado | [#116](https://github.com/guiazca/home-erp/pull/116) | Documentação e passos de *rollback* para versões sem reconciliação de acessos; fundida a 01/12 em `9056a69` | Reauditoria |
| BKP-013 | integrado | [#117](https://github.com/guiazca/home-erp/pull/117) | Limpeza de restos de restauros interrompidos; fundida a 01/12 em `7f48573`. Validação 03/12: 9/9 testes unitários PASS (`restore-leftovers.spec.ts`), integração em backup.sh:43 e restore-live.sh:214 verificada, proteção pre_restore confirmada. **Decisão do proprietário (03/12) #145:** aceitar para utilização experimental com evidências existentes | Lacuna residual validada (#145, 22/12): fluxo real de backup em modo direto no ambiente de desenvolvimento `home-erp-test` apagou as bases e a pasta órfãs com nomes válidos (sufixo `-N`, T/Z maiúsculos) e poupou `_pre_restore_`, a execução atual, nomes inválidos, minúsculas e a base com ligação aberta; teste de integração com PostgreSQL 17 real em `restore-leftovers.itest.ts` |
| BKP-014 | integrado | [#118](https://github.com/guiazca/home-erp/pull/118) | `HOME_ERP_VERSION` obrigatório no `compose.prod.yaml` (verificado no ficheiro); fundida a 01/12 em `87547db` | Reauditoria, release |
| BKP-015 | integrado | [#115](https://github.com/guiazca/home-erp/pull/115) | Bloqueios entre `recovery.sh` e a interface; fundida a 01/12 em `88529e6`; testes da PR. O BKP-021 da mesma PR é achado posterior, fora da contagem | Reauditoria, release |
| BKP-016 | integrado | [#118](https://github.com/guiazca/home-erp/pull/118) | Documento 09 alinhado com o comportamento real; fundida a 01/12 em `87547db` | Reauditoria |
| BKP-017 | integrado | [#119](https://github.com/guiazca/home-erp/pull/119) | Reconhecimento explícito para versões não SemVer (decisão do proprietário, 01/12); fundida a 01/12 em `752bda9`; testes da PR | Validação na interface; reauditoria |
| IMP-005 | integrado | [#97](https://github.com/guiazca/home-erp/pull/97) (código via [#79](https://github.com/guiazca/home-erp/pull/79)/[#80](https://github.com/guiazca/home-erp/pull/80)) | Testes de separador decimal e de datas, unitários, no CI; código na `main` | Reauditoria, release |
| IMP-006 | integrado | [#97](https://github.com/guiazca/home-erp/pull/97) (código via [#79](https://github.com/guiazca/home-erp/pull/79)/[#80](https://github.com/guiazca/home-erp/pull/80)) | Testes de caracteres inválidos, unitários, no CI; código na `main` | Reauditoria, release |
| IMP-007 | integrado | [#97](https://github.com/guiazca/home-erp/pull/97) (código via [#79](https://github.com/guiazca/home-erp/pull/79)/[#80](https://github.com/guiazca/home-erp/pull/80)) | Testes de sufixo D/C, unitários, no CI; código na `main` | Reauditoria, release |
| IMP-016 | integrado | [#97](https://github.com/guiazca/home-erp/pull/97) (código via [#79](https://github.com/guiazca/home-erp/pull/79)/[#80](https://github.com/guiazca/home-erp/pull/80)) | Valor inaceitável recusado em vez de 500; testes unitários no CI | Reauditoria, release |
| IMP-018 | integrado | [#85](https://github.com/guiazca/home-erp/pull/85) | Cada linha não importada aparece com número e motivo; QA em Chrome real PASS WITH NOTES; fundida a 30/11 em `b9a77c2` | Reauditoria |
| IMP-019 | integrado | [#97](https://github.com/guiazca/home-erp/pull/97) (código via [#79](https://github.com/guiazca/home-erp/pull/79)/[#80](https://github.com/guiazca/home-erp/pull/80)) | Datas com anos inválidos recusadas; testes unitários no CI | Reauditoria, release |
| IMP-020 | aceite | [#81](https://github.com/guiazca/home-erp/pull/81), [#88](https://github.com/guiazca/home-erp/pull/88), [#124](https://github.com/guiazca/home-erp/pull/124), [#176](https://github.com/guiazca/home-erp/pull/176) | Limite de 2 000 movimentos anunciado: API devolve `truncated` e `limit`, e o ecrã avisa. Na análise de transferências (#176, 07/12/2026) o corte fica visível (`truncated`, `analysisNote`, candidatos `ambiguous`) e a análise nunca devolve `candidates: []` como se não houvesse transferências. Decisão registada em `docs/reports/rem-004/decisoes.md` | Revisão e QA de #81 e #88 não registadas |
| IMP-022 | integrado | [#85](https://github.com/guiazca/home-erp/pull/85) | Coluna opcional vazia deixa de dar 400 (R2.8, fundida a 30/11) | Reauditoria |
| XIMP-001 | integrado | [#71](https://github.com/guiazca/home-erp/pull/71) | Mapeamento reiniciado por ficheiro; revisão APPROVE WITH NOTES e QA PASS; fundida a 30/11 em `1fe21ab` | Reauditoria, release |
| XIMP-002 | integrado | [#85](https://github.com/guiazca/home-erp/pull/85) | Linhas legítimas por marcar aparecem com motivo; fundida a 30/11 em `b9a77c2` | Reauditoria |
| TRC-013 | integrado | [#85](https://github.com/guiazca/home-erp/pull/85), [#121](https://github.com/guiazca/home-erp/pull/121) | Decisão D9 ratificada a 01/12; implementação `recordedSince` verificada em #121; QA de #85 PASS WITH NOTES | Reauditoria |
| TRC-019 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#122](https://github.com/guiazca/home-erp/pull/122), [#138](https://github.com/guiazca/home-erp/pull/138) | Ligação só com a mesma moeda e ±5 dias (ratificado a 01/12); #122 fundida; validado em PR #138 (02/12); 60 novos testes de bloqueio de importação, rejeição de EUR/BRL e datas >5 dias | Reauditoria, release |
| TRC-022 | integrado | [#71](https://github.com/guiazca/home-erp/pull/71) | Mapeamento do identificador reiniciado por ficheiro (mesma causa que XIMP-001) | Reauditoria |
| DOM-008 | parcial | [#83](https://github.com/guiazca/home-erp/pull/83) | Sem linhas, não há decomposição; DE-13 aprovada. A PR declara por verificar a suite de integração completa, HTTP ponta a ponta e browser | Revisão, QA, validação HTTP e browser |
| DOM-015 | integrado | [#73](https://github.com/guiazca/home-erp/pull/73), [#90](https://github.com/guiazca/home-erp/pull/90), [#138](https://github.com/guiazca/home-erp/pull/138) | Alertas antigos fechados (#73) e confirmação do preço retroativo ao mudar a data (#90); validado em PR #138 (02/12); re-auditoria em background após preço retroativo, testes de integração PostgreSQL | Reauditoria, release |
| CON-008 | integrado | [#107](https://github.com/guiazca/home-erp/pull/107) | Chave de idempotência nas rotas de transações; testes da PR | Reauditoria, release |
| CON-017 | integrado | [#87](https://github.com/guiazca/home-erp/pull/87) | `pg_isready` com `127.0.0.1` nos dois Compose; #87 integrada em `4456b28` com testes de PR e CI verde. **Decisão do proprietário (03/12) #145:** aceitar para utilização experimental | Lacuna residual avaliada (#145, 22/12): modo docker usa TCP em `wait_pg_ready` (#296, `restore-readiness.test.mjs`); modo direto usa `pg_ctl -w` sobre o socket do próprio servidor temporário, que é o transporte do ensaio; ensaio direto verificado em `home-erp-test` |
| CON-018 | integrado | [#107](https://github.com/guiazca/home-erp/pull/107) | Falhas de rede (504, tempo esgotado, respostas que não são JSON) tratadas; testes da PR | Reauditoria, release |
| SEC-003 | integrado | [#87](https://github.com/guiazca/home-erp/pull/87), [#137](https://github.com/guiazca/home-erp/pull/137) | Imagem de produção sem dependências de desenvolvimento, com `check-prod-deps.mjs` (d309b71); validado em PR #137 (02/12); Dockerfile com estágio prod-deps, script check-prod-deps.mjs (42 linhas) e testes (69 linhas) | Reauditoria, release |
| SEC-004 | integrado | [#87](https://github.com/guiazca/home-erp/pull/87), [#137](https://github.com/guiazca/home-erp/pull/137) | Limites de recursos em todos os 4 serviços (postgres 2g/256, api 4g/256, backup-agent 256m/256, web 256m/256); validado em PR #137 (02/12); medições de 29/11 em stack descartável arm64 com carga representativa | Reauditoria, release |
| UI-001 | integrado | [#51](https://github.com/guiazca/home-erp/pull/51), [#137](https://github.com/guiazca/home-erp/pull/137) | Terminar sessão com 4 alterações integradas: networkMode always, texto neutro «A carregar de novo…», stack overflow fix, 401 direct session end; validado em PR #137 (02/12); 15/15 cenários em App.test.tsx passando | Reauditoria, release |
| UI-003 | integrado | [#107](https://github.com/guiazca/home-erp/pull/107) | Mensagens em português, formulário preservado e chave de idempotência reutilizada; testes da PR | Reauditoria, release |
| UI-025 | integrado | [#85](https://github.com/guiazca/home-erp/pull/85) | Ecrã de importação com o resultado de cada linha; QA em Chrome real PASS WITH NOTES | Reauditoria |
| FIN-004 | integrado | [#73](https://github.com/guiazca/home-erp/pull/73), [#138](https://github.com/guiazca/home-erp/pull/138) | Histórico devolve as 36 faturas mais novas (não antigas); validado em PR #138 (02/12); query DESC com reverse(), testes de integração PostgreSQL com 37+ faturas | Reauditoria, release |
| DOM-007 | integrado | [#73](https://github.com/guiazca/home-erp/pull/73), [#138](https://github.com/guiazca/home-erp/pull/138) | Variação comparada no mesmo contrato (não só fornecedor); validado em PR #138 (02/12); busca por `contractId`, testes de integração PostgreSQL com dois contratos do mesmo fornecedor | Reauditoria, release |
| CON-012 | integrado | [#77](https://github.com/guiazca/home-erp/pull/77), [#138](https://github.com/guiazca/home-erp/pull/138) | Cadeia de auditoria com recategorização concorrente: categoria anterior lida dentro do bloqueio de linha; validado em PR #138 (02/12); SELECT FOR UPDATE antes da leitura, testes de concorrência PostgreSQL | Reauditoria, release |
| DOM-014 | integrado | [#84](https://github.com/guiazca/home-erp/pull/84), [#138](https://github.com/guiazca/home-erp/pull/138) | Estados de fatura de cartão no painel derivam da data do household; validado em PR #138 (02/12); householdToday() em vez de new Date(), 34 novos testes de componente com etiquetas de estado | Reauditoria, release |
| IMP-001 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#98](https://github.com/guiazca/home-erp/pull/98) | Regra única de duplicados na `main` (via #80). CI da `main` (run 46470115192, `6fd41d3`): `import-duplicates` 14/14 | Reauditoria, release |
| IMP-002 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#98](https://github.com/guiazca/home-erp/pull/98) | Mesma regra (via #80). CI (run 46470115192): `import-duplicates` 14/14 | Reauditoria, release |
| IMP-008 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#101](https://github.com/guiazca/home-erp/pull/101) | Pagamento de cartão não duplicado. CI (run 46470115192): `import-concurrent-payment` 1/1 e `import-duplicates` 14/14 | Reauditoria, release |
| IMP-009 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#101](https://github.com/guiazca/home-erp/pull/101) | Linha do banco e do cartão não debitam duas vezes. CI (run 46470115192): `import-concurrent-payment` 1/1 | Reauditoria, release |
| IMP-011 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#98](https://github.com/guiazca/home-erp/pull/98) | Motivo por seleção e contagem. CI (run 46470115192): `import-duplicates` 14/14 | Reauditoria, release |
| IMP-012 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80), [#98](https://github.com/guiazca/home-erp/pull/98) | Pré-visualização e confirmação com a mesma regra. CI (run 46470115192): `import-duplicates` 14/14 | Reauditoria, release |
| TRC-004 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80) | Ordem de marcação sem efeito na regra. CI (run 46470115192): `import-duplicates` 14/14 | Reauditoria, release |
| TRC-014 | integrado | [#80](https://github.com/guiazca/home-erp/pull/80) | Pagamento proposto a uma só linha. CI (run 46470115192): `import-duplicates` 14/14 | Reauditoria, release |
| IMP-021 | parcial | [#85](https://github.com/guiazca/home-erp/pull/85), [#130](https://github.com/guiazca/home-erp/pull/130) (com #72 empilhada; #72 fechada sem fusão própria) | Acentos corretos na leitura; #130 recusa texto com U+FFFD em vez de o gravar. CI (run 46470115192): `import-encoding` 13/13; #102 também valida | Original guardado sem os bytes originais; codificações de um byte lidas como Windows-1252 sem aviso; UTF-16 com BOM passa a ser recusado |
| IMP-010 | integrado | [#124](https://github.com/guiazca/home-erp/pull/124) | Declaração obrigatória para possível duplicado de movimento manual (DE-11 ratificada a 01/12); fundida em `9c69c4d` | A API já aceita `linkToTransactionId` e o ImportPage usa-o; confirmar se cobre movimentos manuais ou se fica para a issue #123 |
| TRC-008 | parcial | [#85](https://github.com/guiazca/home-erp/pull/85) | Destino de cada linha visível na confirmação; a PR declara a correção parcial | Destino não gravado: `skippedLines` não é guardado (DE-10 por decidir) |
| TRC-021 | parcial | [#85](https://github.com/guiazca/home-erp/pull/85), [#130](https://github.com/guiazca/home-erp/pull/130) | Caminho `payCardStatementInTx` com a descrição importada (#130) e reserva confirmada; teste de integração da PR | Outros caminhos que gravam descrição (`transactions.service.ts`, `transfer-pairing.service.ts`) |
| CON-013 | integrado | [#77](https://github.com/guiazca/home-erp/pull/77), [#131](https://github.com/guiazca/home-erp/pull/131) | Evento de auditoria com autor em contas, cartões (crédito e alimentação), categorias, recorrências, câmbio, fornecedores e contratos; `@Auth()` nas rotas de controlo (#131); fundida a 02/12 em `9f0b11a`; testes de regressão da PR | Reauditoria, release |
| CON-016 | parcial | [#87](https://github.com/guiazca/home-erp/pull/87), [#131](https://github.com/guiazca/home-erp/pull/131) | Falha de escrita apanhada pelo `put` (disco cheio) apaga o ficheiro parcial; ficheiros órfãos por processo morto ficam por tratar | Processo morto entre `put` e a transação; limpeza adiada para a issue #132 |
| UI-004 | parcial | [#86](https://github.com/guiazca/home-erp/pull/86), [#134](https://github.com/guiazca/home-erp/pull/134) | Leituras falhadas mostram erro em vez de «não há dados» nas contas, cartões, câmbio, entrada, `PersonSelect`, contador, relatórios e calendário; fundida a 02/12 em `6c480d9`; 15 testes falham na `main` antes da correção | Dados em cache sem aviso quando a atualização falha (issue #135); QA em browser e resposta que não é JSON por testar; Configurações → Utilizadores (escrita, UI-003) |
| UI-018 | integrado | [#133](https://github.com/guiazca/home-erp/pull/133) | Edição de contas com controlo de concorrência: `updatedAt` e `expectedUpdatedAt`, HTTP 409 e aviso na interface; fundida a 02/12 em `96831f9`; teste de regressão da PR | Revisão e QA em browser não registadas; reauditoria, release |
| UI-008 | integrado | [#159](https://github.com/guiazca/home-erp/pull/159) | Paginação por cursor e pesquisa no seletor de débitos (`ContractsPage.tsx`); a escolha que sai da lista é limpa e só o débito visível é enviado. `pagination-regression.test.tsx` (componentes reais): 5 testes UI-008 falham com a página da `main` anterior à correção e passam após a correção; integrado a 04/12/2026 em `28689f6` | Reauditoria, release |
| UI-014 | parcial | [#160](https://github.com/guiazca/home-erp/pull/160) | Testes de componente, fundidos em `242ac6d`: `aria-describedby` e `aria-invalid` no início de sessão; falham na `main` antes da correção | revisão |
| UI-023 | integrado | [#160](https://github.com/guiazca/home-erp/pull/160) | Teste de componente, fundido em `242ac6d`: aviso para `#convite=` com formato inválido; falha na `main` antes da correção | revisão |
| PRF-001 | integrado | [#159](https://github.com/guiazca/home-erp/pull/159) | Paginação por cursor na lista de movimentos (`TransactionsPage.tsx`), reposta ao mudar pesquisa ou tipo; página seguinte vazia não diz «Sem transações». `pagination-regression.test.tsx`: 4 testes PRF-001, incluindo 100 prestações futuras à frente do gasto, falham com a página da `main` anterior à correção e passam após a correção. Ordem estável e isolamento por household da API já cobertos em `list-cursor.itest.ts`; integrado a 04/12/2026 em `28689f6` | Reauditoria, release |
| PRF-003 | parcial | [#321](https://github.com/guiazca/home-erp/pull/321) | Seis compras de 120 prestações em simultâneo no mesmo cartão passam (antes, três respondiam `P2028`); recálculo único e escritas em lote; `P2028` responde 503 com `TRANSACTION_TIMEOUT`; testes de rollback e de concorrência | Merge pelo proprietário; revisão independente; importações em paralelo não reproduziram `P2028` (medidas, sem falha); o limite de 120 prestações mantém-se por decisão do proprietário |

<a id="achados-posteriores"></a>

## Achados posteriores à QA-001

Defeitos encontrados **durante** a remediação. **Não entram nas contagens** da auditoria.

| ID | Gravidade | Defeito | Estado | Prova | Falta |
| --- | --- | --- | --- | --- | --- |
| BKP-018 | P1 (decidida) | Depois de um restauro, a API podia ficar a responder 500 até ser reiniciada: uma consulta (a do `/health/ready`) a começar durante o `$disconnect()` deixava o motor do Prisma marcado como iniciado e nunca ligado, e voltar a desligar não o reparava | integrado | Causa lida no `LibraryEngine` do Prisma 6.19.3. Teste de integração que falha com o comportamento anterior e passa com a correção (a API deixa de desligar o motor e espera que o *pool* teste as ligações). [#45](https://github.com/guiazca/home-erp/pull/45): reprodução na *stack* real, 8/8 voltas com carga (antes, 500 permanente à 1.ª); suite 162/162 | Integrada em `c3edc32` (QA `PASS WITH NOTES`, CI da `main` verde). Reauditoria. Custo: cerca de 16 s a mais de manutenção depois de um restauro |
| BKP-019 | P2 (proposta) | O ensaio de restauro em modo do anfitrião deixa um volume anónimo com a base restaurada (dados pessoais) na máquina | integrado | [#41](https://github.com/guiazca/home-erp/pull/41), `8eb65b3`: `scripts/test-restore-cleanup.mjs` (27/27; 30/30 com a retenção), com sentinelas que sobrevivem; revisão final `APPROVE`; QA independente `PASS` (fuga reproduzida na base, ausente no candidato) | Reauditoria; volumes antigos removem-se pelo documento 09 |
| BKP-020 | P0 (proposta) | Uma base recriada sem dados continuava a produzir backups com êxito, que empurravam os bons para fora da retenção | integrado | [#53](https://github.com/guiazca/home-erp/pull/53): `test-backup-consistency.mjs` (secção J3) 86/86; QA com o `backup.sh` e o serviço reais: nenhum conjunto com utilizadores apagado (antes, apagados) | Classificação pelo proprietário. Resta: a limpeza ainda corre depois de um backup sem utilizadores (pode apagar excedentes que um backup normal também apagaria); outras perdas parciais não são detetadas |
| BKP-021 | P1 (proposta) | Dois restauros com o mesmo segundo no nome: o *rollback* do segundo trata a cópia do primeiro como sua, apaga a base em uso e diz que repôs o estado anterior | integrado | [#187](https://github.com/guiazca/home-erp/pull/187): o regex das cópias `_pre_restore_` (`pre_restore_where()` em `lib.sh`) aceita o sufixo `-N` que `get_unique_stamp()` dá em colisões; antes, a recuperação ignorava essas cópias. Teste 7 de `test-bkp021-regression.sh` (TDD: falhou antes, passa depois); testes 1-6 do mesmo ensaio passam, incluindo (a) colisões com bases `pre_restore` existentes e (b) falhas de consulta ao PostgreSQL tratadas como erro, não como base inexistente. `test-bkp021-collision.sh` testa uma cópia local da função e não serve de prova. Ordenação: `copy_order()` ordena por carimbo e depois pelo sufixo como número (`-100` antes de `-9`); `test-bkp021-order.sh` corre o SQL em PostgreSQL 16 real e falhou com `ORDER BY datname DESC` (escolhia `-9`) | A CI não corre os ensaios de BKP-021. `test-restore-recovery.mjs` (PostgreSQL 16 real, Docker): 157/158; a falha («nothing was lost», cenas C e D) é igual com os scripts de `origin/main`, por isso não é desta alteração. Integrado; ensaios de BKP-021 fora da CI |
| CON-019 | P2 (proposta) | Uma ligação de recuperação emitida enquanto o acesso é retirado pode ficar válida | integrado | [#202](https://github.com/guiazca/home-erp/pull/202). Teste de integração «a link issued while the access is being withdrawn…» em `access-control.itest.ts`: antes da correção sobra 1 ligação válida depois da retirada; depois, 0, e a retirada espera pela emissão. Ramo `fix/con019-sec005-recuperacao-logout`. Decisão de ordem de bloqueios em ADR-0032 (Proposto) | QA independente no SHA integrado. Ligações sem household (linha de comando) não são revogadas pela retirada: ADR-0032, por decidir |
| SEC-005 | P2 (proposta) | Terminar sessão responde 204 mesmo que a escrita da revogação falhe: uma cópia do cookie continua válida | integrado | [#202](https://github.com/guiazca/home-erp/pull/202). `session-logout.itest.ts`, com falha de escrita forçada por *trigger* na base descartável: antes, o `logout` resolvia e o endpoint limpava o cookie; depois, responde 503 com mensagem genérica, a sessão continua aberta e a repetição termina-a e a cópia deixa de abrir. Ramo `fix/con019-sec005-recuperacao-logout` | Revisão e integração pelo proprietário; QA independente no SHA integrado |
| CON-020 | P2 | Uso de uma ligação de recuperação e retirada de acesso em simultâneo dão deadlock (`40P01`), e a operação falha em vez de concluir | integrado | [#202](https://github.com/guiazca/home-erp/pull/202). Log do PostgreSQL de desenvolvimento: `reset` com o token bloqueado à espera das sessões; `revoke` com as sessões bloqueadas à espera do token. Antes, 2 deadlocks em 4 corridas do teste de três operações; depois da correção, 0 em 6 corridas do mesmo teste. Mesmo ramo | Revisão e integração pelo proprietário; QA independente no SHA integrado. Ordem de bloqueios em ADR-0032 |
| IMP-023 | P2 (proposta) | Duas pré-visualizações do mesmo extrato: a segunda confirmação descarta uma linha já importada pela primeira e marca-a como importada, sem movimento nem ligação | integrado | [#191](https://github.com/guiazca/home-erp/pull/191): teste `import-duplicates.itest.ts`, bloco D1: falha antes da correção (`isImported` a true) e passa depois, com a declaração posterior a produzir um movimento | Reauditoria, release |
| IMP-024 | P3 (proposta) | A mensagem «Talvez duplicado» diz que a confirmação recusa a linha sem declaração, mas a API só a recusa quando há um movimento registado em ±3 dias | integrado | [#191](https://github.com/guiazca/home-erp/pull/191): revisão do texto contra `imports.service.ts` (confirmação) e `ImportPage.tsx`; sem teste de texto | Sem teste de texto; reauditoria, release |
| FIN-016 | P1 (proposta) | Um pagamento de fatura registado depois de a saída bancária já ter sido importada como despesa cobra o mesmo dinheiro duas vezes: a conta sai duas vezes e a despesa conta o pagamento, a somar às compras do cartão | integrado | [#190](https://github.com/guiazca/home-erp/pull/190): teste de integração `apps/api/test/integration/card-payment-bank-expense.itest.ts`: 3 de 4 falham antes da correção (pagamento aceite em silêncio; duas saídas de 100 na conta; gasto a 400 em vez de 300) e 4/4 passam depois. Dois testes novos do formulário em `cards.test.tsx`. Ramo `fix/fin-cartao-pagamento-importado` | QA independente no SHA integrado. Pagamentos já duplicados antes da correção não são corrigidos: identificá-los é outra tarefa |
| FIN-017 | P2 (proposta) | O saldo da conta e o total do ecrã Contas e do painel incluíam movimentos com data futura, sem os separar do saldo de hoje | integrado | Auditoria de uso real (13/12, FIN-A1): teste `accounts.service.spec.ts` «FIN-017» (saldo de hoje 400, previsto -700) e teste do ecrã Contas; saldo atual e previsto são campos separados, o painel de contas mostra «previsto» só quando difere | Reauditoria, release; o histórico e os relatórios não mudam |
| FIN-018 | P2 (proposta) | Uma fatura de serviço de um fornecedor sem contrato não se podia dar por paga: ficava «Vencido» para sempre no calendário | integrado | Auditoria de uso real (13/12, FIN-A2); API `POST /bills/:id/payments` já aceitava sem contrato; a interface passa a mostrar a ligação de débitos a qualquer fatura (`BillPayments`) | Cancelar uma fatura por pagar não tem endpoint; fica por decidir (ADR) |
| UI-029 | P3 (proposta) | As categorias de despesa apareciam sem ordenação alfabética, sem respeitar a hierarquia | integrado | Teste `categories-order.spec.ts` (ordenação pt por pai e filho) | Reauditoria, release |
| UI-030 | P3 (proposta) | Mensagens de validação mostravam montantes no formato da API: «(80.00)», «(70.00)», «(9.80 EUR)» | integrado | Teste `money.spec.ts` (`moneyText`: vírgula decimal, duas casas); os serviços que escreviam os montantes passam a usá-lo | Confirmar a taxa efetiva com 11 casas noutras mensagens; o formato «Contratado 39.99 EUR» está especificado e não muda |
| UI-031 | P3 (proposta) | Percentagens do orçamento apareciam como «110.0%», sem formato pt-PT | integrado | Testes `format.test.ts` (`formatPercent`) e `BudgetPage.test.tsx` | Reauditoria, release |
| UI-032 | P3 (proposta) | O pagamento de fatura de cartão aparecia como «Visa CGD → CGD Ordenado», com a seta no sentido inverso ao do dinheiro | integrado | Teste `transactions-direction.test.tsx`; a contabilidade não muda | Reauditoria, release |
| UI-033 | P3 (proposta) | Depois de um backup terminar, a lista de backups no destino só se atualizava ao recarregar a página | integrado | Teste `BackupPage.test.tsx` «UI-033» (novo backup aparece sem recarregar); as listas são atualizadas quando a tarefa deixa de estar em curso | Tamanho diferente entre tabelas e «Por verificar» após ensaio ficam por tratar |

## Como ler a coluna «Prova»

**C** repetido pela coordenação · **R** revisão cruzada independente · **D** encontrado em separado por dois auditores · **U** um só auditor, com reprodução (ou, em documentação, comparação direta) · **S** suspeita por leitura de código · **B** reprodução independente bloqueada. Auditores, revisores e coordenação são o mesmo modelo de IA: a independência é de contexto e de instrumentos.

## P0 (6)

| ID | Área | Defeito | Também registado como | Prova | C | Notas |
| --- | --- | --- | --- | --- | --- | --- |
| SEC-001 | Segurança | Um pedido sem autenticação derruba a API e repõe o limite de login | — | C R | C2 | Integrado na `main`, sem release. Afeta a 0.3.0. Produção por conter |
| BKP-001 | Backup | Uma escrita durante o backup torna-o irrecuperável, com «sucesso» | — | C R | C3 | Integrado na `main`, sem release. 0.3.0 também |
| BKP-003 | Backup | Um original danificado leva a retenção a apagar todos os backups restauráveis | — | C R | C3 | Integrado na `main`, sem release. 0.3.0 também |
| BKP-005 | Segurança | A mitigação do login da 0.3.0 contorna-se | XSEC-002 | B | C2 | Integrado na `main`, sem release. Duas execuções e uma orientada; **sem reprodução independente às cegas**. Corrigida nos ficheiros da mitigação; **só protege depois de o proprietário os aplicar** |
| BKP-007 | Restauro | A recuperação de um restauro interrompido apaga o estado anterior | — | C R | C3 | Integrado na `main`, sem release. Não ocorre na 0.3.0 |
| BKP-010 | Restauro | Rollback falso com o PostgreSQL em baixo; instância vazia e tomável | — | C R | C3 | Integrado na `main`, sem release. 0.3.0 também |

## P1 (22)

| ID | Área | Defeito | Também registado como | Prova | C | Notas |
| --- | --- | --- | --- | --- | --- | --- |
| BKP-002 | Backup | Ficheiros arquivados antes do dump: backup «com êxito» irrecuperável | — | R | C3 | Integrado na `main`, sem release. 0.3.0 também. Mesma causa que BKP-001 |
| BKP-004 | Backup | Um backup por cada hora perdida apaga os anteriores | — | R | C3 | Integrado na `main`, sem release. 0.3.0: código idêntico |
| BKP-006 | Backup | Pastas com data futura destroem a retenção, incluindo o backup novo | — | C R | C3 | Integrado na `main`, sem release. 0.3.0 também |
| BKP-008 | Restauro | Escritas confirmadas ficam fora do backup de segurança e da base restaurada | — | R | C3 | Integrado na `main`, sem release. |
| BKP-011 | Restauro | A recuperação documentada não converge e pode repor a palavra-passe antiga | — | C R | C3 | Integrado na `main`, sem release. |
| IMP-001 | Importação | Compra legítima repetida vem «Duplicado»; com o pedido da web pode criar a mais | TRC-006 | D R | C3 | Integrado na `main`, sem release. Avaliações P1–P2. P1: o pedido que a própria web monta cria a mais |
| IMP-002 | Importação | Identificador repetido: 3 «Novo», 1 gravada, sem motivo | TRC-005 | D R | C3 | Integrado na `main`, sem release. Avaliações P1–P2. P1: duas das três avaliações; movimento legítimo não gravado |
| IMP-003 | Importação | Aspas soltas fundem linhas; valor ou data vêm de outra linha | TRC-002 | D R | C3 | Integrado na `main`, sem release. |
| IMP-005 | Importação | Valor incompatível com o separador decimal é multiplicado por 10 ou 100 | — | C D R | C3 | Integrado na `main`, sem release. Nos leitores BB e Bradesco o separador é fixo e não há aviso (confirmado no código compilado) |
| IMP-008 | Importação | A mesma linha de pagamento de cartão cria dois pagamentos | TRC-001 | D R | C3 | Integrado na `main`, sem release. |
| XIMP-001 | Importação | O mapeamento de um ficheiro passa para o seguinte (valores 100×, datas trocadas) | — | C | C2 | Integrado na `main`, sem release. |
| TRC-003 | Importação | Um CR isolado funde duas linhas: valor alterado e movimento perdido | — | R | C3 | Integrado na `main`, sem release. Gatilho pouco provável |
| TRC-004 | Importação | A ordem em que se marcam as linhas faz perder uma compra legítima | — | R | C3 | Integrado na `main`, sem release. |
| FIN-002 | Relatórios | «Despesas por pessoa» fica errado e negativo com tarifa | — | R | C1 | Integrado na `main`, sem release. |
| FIN-004 | Faturas | O histórico devolve as 36 faturas mais antigas | DOM-006, UI-006 | D R | C2 | Integrado na `main`, sem release. Avaliações P1–P2. **P1, contra a revisão cruzada:** o contorno que ela aponta é pela API (faturas com contrato) ou o calendário, que não serve para comparar. 2 avaliações P1, 2 P2 |
| CON-001 | Concorrência | Decisão sobre dinheiro devolvido fica ativa sem dinheiro devolvido | — | C | C3 | Integrado na `main`, sem release. **Bloqueador da RC** |
| CON-015 | Concorrência | A mesma despesa liquida duas cobranças, sem saída pela API | — | C | C3 | Integrado na `main`, sem release. **Bloqueador da RC** |
| CON-008 | Concorrência | Sem idempotência, uma resposta perdida duplica o movimento | — | C | C3 | Integrado na `main`, sem release. **Bloqueador da RC** |
| UI-001 | Interface | A web não permite terminar sessão | — | R | C2 | Integrado na `main`, sem release. Validado em PR #137 (02/12); logout com 4 alterações integradas Avaliações P1–P2. **P1, contra a revisão cruzada:** o contorno dela (apagar os dados do site) não revoga a sessão no servidor |
| UI-002 | Interface | «1.234» é guardado como 1,234 em faturas, recorrências, repartição e regularização | — | R | C2 | Integrado na `main`, sem release. |
| UI-003 | Interface | Falha de rede sem mensagem; repetir duplica | — | R | C2 | Integrado na `main`, sem release. |
| UI-019 | Interface | Emparelhar é um clique sem confirmação e anular não repõe os originais | — | R | C2 | Integrado na `main`, sem release. Avaliações P0–P2. **P1, contra a revisão cruzada (P2):** ela refez o estado nos ecrãs, mas com registos **novos** e dados que deixam de estar visíveis. **P0** se «recuperação» exigir repor os originais |

## P2 (58 confirmados e 1 suspeita(s))

| ID | Área | Defeito | Também registado como | Prova | C | Notas |
| --- | --- | --- | --- | --- | --- | --- |
| SEC-002 | Segurança | Byte NUL em texto livre dá 500; em desenvolvimento expõe caminhos | — | R | C1 | Integrado na `main`, sem release. |
| SEC-003 | Operação | A imagem da API leva dependências de desenvolvimento | — | R | C2 | Integrado na `main`, sem release. Validado em PR #137 (02/12); imagem de produção com check-prod-deps.mjs |
| SEC-004 | Operação | Só o backup-agent tem limites de recursos (contra o invariante I12) | — | R | C2 | Integrado na `main`, sem release. Validado em PR #137 (02/12); todos os 4 serviços com mem_limit e pids_limit |
| BKP-012 | Restauro | Rollback para a 0.3.0 repõe acessos antigos; documentação incompleta | — | U | C2 | Integrado na `main`, sem release. O auditor chamou-lhe limitação conhecida; conta-se pela documentação incompleta, que é o defeito |
| BKP-014 | Operação | Sem `HOME_ERP_VERSION`, o compose resolve para a 0.2.0 | — | U | C1 | Integrado na `main`, sem release. |
| BKP-015 | Restauro | `recover.sh` em paralelo com a interface pode retirar o bloqueio do outro | — | S | C2 | Integrado na `main`, sem release. |
| BKP-017 | Restauro | O reconhecimento «backup de versão mais recente» desliga-se em silêncio | XCR-002 | C R | C2 | Integrado na `main`, sem release. Avaliações P2–P3. P2: revisão cruzada |
| IMP-004 | Importação | Leitores BB e Bradesco descartam linhas sem registo | TRC-011 | D R | C2 | Integrado na `main`, sem release. Avaliações P1–P2. P2 até um extrato real mostrar as formas que perdem movimentos |
| IMP-006 | Importação | Células ambíguas aceites com outro valor | TRC-016 | D R | C2 | Integrado na `main`, sem release. Avaliações P1–P2. P2: revisão cruzada da importação |
| IMP-007 | Importação | Sufixo D/C lido com o sinal errado (formato não demonstrado) | — | R | C2 | Integrado na `main`, sem release. Avaliações P1–P2. P2: formato não demonstrado |
| IMP-009 | Importação | Linha do banco e linha do cartão confirmadas juntas tiram o dinheiro duas vezes | — | R | C3 | Integrado na `main`, sem release. |
| IMP-010 | Importação | A web não liga a um movimento manual; marcar duplica | — | R | C2 | Integrado na `main`, sem release. Reconciliado a 13/12/2026 com ADR-0030 e com a implementação: a ligação a movimento manual existe na API e na web, e a declaração é obrigatória. A ratificação de 1/12 previa não ligar; o ADR-0030 (7/12) tornou a ligação parte do desenho. |
| IMP-011 | Importação | Linhas escolhidas ignoradas sem motivo, com o lote fechado | TRC-007 | D R | C2 | Integrado na `main`, sem release. Avaliações P1–P3. P2: revisão cruzada; a perda alcançável pela web já conta em TRC-004 e IMP-002 |
| IMP-012 | Importação | Pré-visualização e confirmação comparam de forma diferente | TRC-012 | D R | C2 | Integrado na `main`, sem release. Avaliações P2–P3. P2: a igualdade entre pré-visualização e confirmação é obrigatória |
| IMP-014 | Importação | Confirmação interrompida: movimentos gravados que o lote e a auditoria não contam | TRC-015 | D R | C3 | Integrado na `main`, sem release. Avaliações P2–P3. P2: o lote e a auditoria ficam errados |
| IMP-015 | Importação | Extrato em EUR numa conta BRL só avisa e grava 1:1 | — | R | C2 | Integrado na `main`, sem release. |
| IMP-018 | Importação | Reler a pré-visualização perde os erros e a linha com erro é confirmável | TRC-009 | D R | C2 | Integrado na `main`, sem release. Avaliações P2–P3. P2: linha com erro confirmável |
| IMP-021 | Importação | Importação de benefícios corrompe acentos, incluindo o original guardado | — | R | C2 | Parcialmente corrigido. Avaliações P2–P3. P2: corrompe o original guardado |
| IMP-022 | Importação | Coluna opcional vazia dá 400 e bloqueia os ficheiros seguintes | — | R | C2 | Integrado na `main`, sem release. Avaliações P2–P3. P2: bloqueia os ficheiros seguintes |
| XIMP-002 | Importação | Linhas legítimas ficam por marcar e o resultado diz «Ignoradas: 0» | — | U | C2 | Integrado na `main`, sem release. |
| TRC-008 | Importação | Não se descobre o destino de cada linha | — | U | C2 | Parcialmente corrigido. |
| TRC-010 | Importação | Números de linha diferentes dos do ficheiro | — | U | C2 | Integrado na `main`, sem release. |
| TRC-013 | Importação | Registo manual depois da pré-visualização duplica sem aviso | — | U | C3 | Integrado na `main`, sem release. Regra D9 aprovada (1/12/2026); corrigido em main com testes de regressão; QA independente antes da integração |
| TRC-014 | Importação | O mesmo pagamento é proposto a duas linhas | — | U | C2 | Integrado na `main`, sem release. |
| TRC-018 | Importação | Ficheiro com `;` e muitas vírgulas é recusado | — | U | C2 | Integrado na `main`, sem release. |
| TRC-019 | Importação | Ligação aceita qualquer data e uma linha BRL ligada a um movimento EUR (API) | — | U | C2 | Integrado na `main`, sem release. Validado em PR #138 (02/12); ligação: mesma moeda e ±5 dias (ratificado 1/12/2026) |
| FIN-001 | Relatórios | A lista mostra a tarifa como valor da transferência | — | R | C1 | Integrado na `main`, sem release. |
| FIN-003 | Exportação | CSV simples perde o destino, valor e moeda entre contas com o mesmo nome | — | R | C1 | Integrado na `main`, sem release. |
| FIN-005 | API | Paginação por cursor omite e repete linhas quando há empates | — | R | C2 | Integrado na `main`, sem release. |
| FIN-006 | Datas | Datas impossíveis ou com hora mudam de dia, mês ou fatura de cartão | DOM-009, DOM-010 | D R | C1 | Integrado na `main`, sem release. |
| DOM-001 | Recorrências | Cobrança paga ou descartada reaparece ao mudar o dia | — | R | C2 | Integrado na `main`, sem release. |
| DOM-002 | Recorrências | Pausar apaga cobranças vencidas por pagar | — | R | C2 | Integrado na `main`, sem release. Avaliações P1–P2. P2; P1 se o proprietário tratar as cobranças vencidas como registos |
| DOM-003 | Recorrências | Mudar para um dia já passado faz desaparecer o período corrente | — | R | C2 | Integrado na `main`, sem release. |
| DOM-004 | Orçamento | Fatura paga continua comprometida e gera «não chegou» | — | R | C2 | Integrado na `main`, sem release. |
| DOM-005 | Recorrências | Buraco de períodos após uma paragem longa | — | R | C2 | Integrado na `main`, sem release. |
| DOM-007 | Faturas | A variação compara contratos diferentes | — | R | C2 | Integrado na `main`, sem release. |
| DOM-008 | Faturas | Uma linha pontual, ou a falta de linhas, é atribuída à tarifa | — | R | C2 | Parcialmente corrigido. |
| CON-002 | Concorrência | Criações em paralelo geram recorrências duplicadas | — | R | C3 | Integrado na `main`, sem release. |
| CON-004 | Concorrência | As verificações repõem como em falta uma cobrança paga ou descartada | — | R | C3 | Integrado na `main`, sem release. |
| CON-009 | Concorrência | Gerar cobranças durante uma edição deixa duas no mesmo mês | — | R | C3 | Integrado na `main`, sem release. Reproduz-se pela rota da web (dois PATCH) |
| CON-018 | Interface | 504 em HTML: sem mensagem; novo envio duplica | — | C | C2 | Integrado na `main`, sem release. |
| UI-004 | Interface | Erro da API apresentado como «não há dados» | — | R | C2 | Parcialmente corrigido. |
| UI-005 | Interface | Sessão revogada não leva ao login; dados em cache visíveis | — | R | C2 | Integrado na `main`, sem release. |
| UI-008 | Interface | O seletor de débito só oferece as 200 despesas mais recentes | — | U | C2 | Integrado na `main`, sem release. |
| UI-009 | Interface | Quem só lê vê ações de escrita | — | U | C2 | — |
| UI-010 | Interface | Valores fora de vista em larguras estreitas | — | U | C1 | Fundido; validação por registar. |
| UI-011 | Acessibilidade | Todos os ecrãs têm o mesmo título | — | U | C1 | — |
| UI-012 | Acessibilidade | Contorno dos campos abaixo do contraste exigido | — | U | C2 | — |
| UI-013 | Acessibilidade | O foco do teclado perde-se | — | U | C2 | — |
| UI-014 | Acessibilidade | Erros genéricos ou em inglês, sem associação ao campo | — | U | C2 | Parcialmente corrigido. |
| UI-015 | Interface | Moeda preferida ignorada | — | U | C1 | Integrado na `main`, sem release. |
| UI-016 | Acessibilidade | Arquivados abaixo do contraste exigido | — | U | C1 | — |
| UI-018 | Interface | Um formulário desatualizado repõe notas antigas | — | U | C2 | Integrado na `main`, sem release. |
| UI-024 | Acessibilidade | Estados do calendário só diferem na cor do contorno | — | U | C2 | — |
| UI-027 | Interface | Conta ou cartão alimentação sem movimentos não grava edições | — | R | C2 | Integrado na `main`, sem release. |
| PRF-001 | Interface | Transações mostra só 100 linhas, sem paginação; prestações futuras escondem o que já se gastou | FIN-010, UI-007 | D R | C1 | Integrado na `main`, sem release. Avaliações P1–P2. P2: a revisão cruzada confirmou a pesquisa e o CSV como contorno (1 avaliação P1, 3 P2). P1 se rever o mês neste ecrã for função essencial |
| PRF-002 | Desempenho | Relatório de benefícios dá sempre 500 acima de ~33 mil movimentos | — | U | C2 | Integrado na `main`, sem release. |
| PRF-003 | Desempenho | Transações de 5 s expiram com um 500 genérico | CON-011, IMP-013 | D | C2 | Parcialmente corrigido. |
| PRF-004 | Desempenho | Importação grande passa os 60 s do proxy e o ecrã não diz nada | — | R | C2 | — |

## P3 (40 confirmados e 1 suspeita(s))

| ID | Área | Defeito | Também registado como | Prova | C | Notas |
| --- | --- | --- | --- | --- | --- | --- |
| BKP-009 | Restauro | Troca de administrador entre backup e restauro (exige SQL) | — | U | C2 | Integrado na `main`, sem release. |
| BKP-013 | Backup | Bases e pastas órfãs com cópias de dados nunca são apagadas | — | C | C2 | Integrado na `main`, sem release. Integrado PR #117 (01/12). Validação 03/12: 9/9 testes unitários PASS, integração em backup.sh:43 e restore-live.sh:214, proteção pre_restore confirmada. **Decisão do proprietário (03/12) #145:** aceitar para utilização experimental com evidências existentes. Lacuna residual validada (#145, 22/12): fluxo real de backup em modo direto com bases e pastas órfãs com nomes válidos (identificadores SQL delimitados, T/Z maiúsculos), no ambiente `home-erp-test`, e teste de integração com PostgreSQL 17 real. Não bloqueia release. |
| BKP-016 | Documentação | O documento 09 contradiz o comportamento | — | U | C1 | Integrado na `main`, sem release. |
| IMP-016 | Importação | Um valor inaceitável dá 500 ao ficheiro inteiro | TRC-017 | D R | C1 | Integrado na `main`, sem release. |
| IMP-017 | Importação | A linha «original» BB/Bradesco é reconstruída e perde colunas | — | R | C2 | Integrado na `main`, sem release. |
| IMP-019 | Importação | Datas malformadas aceites | — | R | C1 | Integrado na `main`, sem release. |
| IMP-020 | Importação | O emparelhamento só vê os 2000 movimentos mais recentes | — | R | C2 | Limitação aceite. |
| XIMP-003 | Importação | BB: valor «D» invertido duas vezes na conferência de saldos | — | U | C1 | Integrado na `main`, sem release. |
| TRC-020 | Importação | Contador desatualizado; coluna inexistente aceite | — | U | C1 | Integrado na `main`, sem release. |
| TRC-021 | Importação | Pagamento novo grava outra descrição | — | U | C1 | Parcialmente corrigido. |
| TRC-022 | Importação | Depois de «Recomeçar» envia a coluna de identificador anterior | — | U | C1 | Integrado na `main`, sem release. |
| FIN-007 | API | Entrada inválida dá 500 | — | U | C1 | Integrado na `main`, sem release. |
| FIN-008 | Cartões | Parcelamento altera o total em silêncio com casas a mais | — | R | C2 | Integrado na `main`, sem release. Avaliações P2–P3. P3: revisão cruzada; diferença até meia unidade mínima, só com casas a mais |
| FIN-009 | API | Aceita entradas contraditórias | — | U | C1 | Integrado na `main`, sem release. |
| FIN-011 | Interface | As barras do histórico comparam moedas numa só escala | — | S | C1 | — |
| FIN-013 | Documentação | Documentação financeira errada | — | U | C1 | Integrado na `main`, sem release. |
| DOM-011 | Cartões | Valores minúsculos: 500, soma diferente, valor impagável | — | U | C1 | Integrado na `main`, sem release. |
| DOM-012 | Benefícios | Carregamento por transferência noutra moeda aceite (contra a ADR-0017) | — | U | C2 | Integrado na `main`, sem release. |
| DOM-013 | Benefícios | Recorrência de benefício soma no «a pagar» do banco | — | U | C2 | Integrado na `main`, sem release. |
| DOM-014 | Cartões | O estado da fatura de cartão não segue o tempo | — | U | C1 | Integrado na `main`, sem release. |
| DOM-015 | Faturas | Alertas antigos ficam abertos após preço retroativo | — | U | C1 | Integrado na `main`, sem release. Validado em PR #138 (02/12); re-auditoria em background após preço retroativo |
| CON-003 | Concorrência | Alertas de cobrança em falta duplicados | — | U | C1 | Integrado na `main`, sem release. |
| CON-005 | Concorrência | Duas despesas diferentes com comerciante novo: uma recusada | — | R | C3 | Integrado na `main`, sem release. Avaliações P2–P3. P3: revisão cruzada; erro visível e repetir resulta |
| CON-006 | Concorrência | `PATCH` parciais concorrentes gravam um contrato inválido | — | R | C3 | Integrado na `main`, sem release. Avaliações P2–P3. P3: revisão cruzada; só pela API e recuperável |
| CON-007 | Concorrência | Fornecedores que só diferem em maiúsculas, em paralelo | — | U | C1 | Integrado na `main`, sem release. |
| CON-010 | Concorrência | Duas ligações de recuperação válidas ao mesmo tempo | — | U | C1 | Integrado na `main`, sem release. |
| CON-012 | Auditoria | Cadeia de auditoria quebrada em alterações concorrentes | — | U | C2 | Integrado na `main`, sem release. |
| CON-013 | Auditoria | Escritas sem evento de auditoria ou sem autor | — | U | C2 | Integrado na `main`, sem release. |
| CON-014 | Concorrência | Saldo inicial alterado depois de já haver movimentos | — | U | C2 | Integrado na `main`, sem release. |
| CON-016 | Operação | Ficheiros órfãos com dados de extratos | — | U | C1 | Parcialmente corrigido. |
| CON-017 | Operação | «Pronto» antes de o TCP aceitar ligações | — | U | C1 | Integrado na `main`, sem release. Integrado PR #87 (via #131). **Decisão do proprietário (03/12) #145:** aceitar para utilização experimental. Lacuna residual avaliada (#145, 22/12): restauro docker espera por TCP (#296, `restore-readiness.test.mjs`); modo direto espera pelo socket do servidor temporário (`pg_ctl -w`), transporte que o ensaio usa; ensaio direto verificado em `home-erp-test`. Não bloqueia release. |
| UI-017 | Interface | O ano do relatório anual não se consegue escrever | — | U | C1 | Integrado na `main`, sem release. |
| UI-020 | Localização | Datas e decimais fora do formato português | — | U | C1 | Integrado na `main`, sem release. PR #140 integrado em fc5d492; component tests demonstrate decimal separator fix completely; validation coverage-driven |
| UI-021 | Interface | Estados enganadores | — | U | C1 | Integrado na `main`, sem release. |
| UI-022 | Interface | Formulários perdem-se sem aviso | — | U | C1 | — |
| UI-023 | Interface | Convite ignorado em silêncio | — | U | C1 | Integrado na `main`, sem release. |
| UI-025 | Interface | Importação: usabilidade e foco | — | U | C2 | Integrado na `main`, sem release. |
| UI-026 | Localização | Coluna «Data (UTC)» com hora local (respostas simuladas) | — | U | C1 | Integrado na `main`, sem release. |
| UI-028 | Interface | Montantes enormes aparecem com um cêntimo a menos | FIN-012 | D | C1 | Integrado na `main`, sem release. |
| PRF-006 | Operação | Pedido abandonado não deixa registo de conclusão | — | U | C1 | Integrado na `main`, sem release. |
| PRF-007 | Desempenho | A paginação por cursor não limita as linhas na base | — | U | C1 | Integrado na `main`, sem release. |

## Restantes por funcionalidade

Defeitos confirmados sem correção completa (estado diferente de integrado), agrupados pela funcionalidade. Não entram nas contagens por gravidade acima. Ordenados por gravidade; C é a complexidade estimada.

| Funcionalidade | Restantes | P0 | P1 | P2 | P3 | Identificadores (gravidade, C) |
| --- | --- | --- | --- | --- | --- | --- |
| Acessibilidade | 6 | 0 | 0 | 6 | 0 | UI-011 (P2, C1), UI-012 (P2, C2), UI-013 (P2, C2), UI-014 (P2, C2), UI-016 (P2, C1), UI-024 (P2, C2) |
| Desempenho | 2 | 0 | 0 | 2 | 0 | PRF-003 (P2, C2), PRF-004 (P2, C2) |
| Faturas | 1 | 0 | 0 | 1 | 0 | DOM-008 (P2, C2) |
| Importação | 4 | 0 | 0 | 2 | 2 | IMP-021 (P2, C2), TRC-008 (P2, C2), IMP-020 (P3, C2), TRC-021 (P3, C1) |
| Interface | 4 | 0 | 0 | 3 | 1 | UI-004 (P2, C2), UI-009 (P2, C2), UI-010 (P2, C1), UI-022 (P3, C1) |
| Operação | 1 | 0 | 0 | 0 | 1 | CON-016 (P3, C1) |

## Estados por dimensão (não integrados)

Separa três coisas: **implementação** (o código existe e está completo?), **integração** (está na `main`?) e **validação** (o que foi provado e o que falta). **Necessidade** diz o que falta de facto: desenvolvimento, decisão do proprietário, revisão independente, validação (dados reais ou ambiente) ou adiamento por decisão do proprietário.

| ID | G | Implementação | Integração | Validação | Necessidade | Falta concretamente |
| --- | --- | --- | --- | --- | --- | --- |
| IMP-020 | P3 | completa com limitação aceite | na main (#81, #88, #124) | Limite testado no CI | revisão | Revisão e QA de #81 e #88 (declaradas por fazer) |
| IMP-021 | P2 | parcial | na main (#85, #130; #72 fechada, empilhada) | CI: `import-encoding` 13/13 e #102; #130 com teste de integração | desenvolvimento | Original guardado sem bytes originais (a API recebe texto UTF-8); codificações de um byte lidas como Windows-1252 sem aviso; #130 recusa U+FFFD e UTF-16 com BOM |
| TRC-008 | P2 | parcial | na main (#85) | Testes da PR; declarado parcial | decisão | Destino de cada linha não é gravado (`skippedLines`); DE-10 por decidir |
| TRC-021 | P3 | parcial | na main (#85, #130) | Teste de integração de #130 e testes de `payCardStatementInTx` | desenvolvimento | Outros caminhos que gravam descrição em `transactions.service.ts` e `transfer-pairing.service.ts` |
| DOM-008 | P2 | parcial | na main (#83) | Não verificado: suite completa, HTTP e browser (declarado) | decisão | A PR declara «parcial» sem descrever o que falta; confirmar o âmbito com o proprietário |
| CON-016 | P3 | parcial | na main (#87, #131) | Testes do caso de disco cheio; #131 sem teste de processo morto | adiado | Processo morto entre `put` e a transação; limpeza adiada para a issue #132 |
| UI-004 | P2 | parcial | na main (#86, #134) | Testes de #134 (15 falham na `main` antes da correção); sem QA em browser | desenvolvimento | Cache sem aviso (issue #135); resposta que não é JSON e browser por testar; `/contas`, `/cartoes`, `PersonSelect` e contador já cobertos |
| UI-009 | P2 | não implementada | não | não | desenvolvimento | Quem só lê vê ações de escrita |
| UI-010 | P2 | completa | na main (#78) | CI: testes de web | revisão | Revisão e QA de #78; Safari, Firefox e leitor de ecrã por testar |
| UI-011 | P2 | não implementada | não | não | adiado | Todos os ecrãs com o mesmo título (adiado por decisão do proprietário em 02/12/2026; issue #129) |
| UI-012 | P2 | não implementada | não | não | adiado | Contraste do contorno dos campos (adiado por decisão do proprietário em 02/12/2026; issue #129) |
| UI-013 | P2 | não implementada | não | não | adiado | Foco do teclado (adiado por decisão do proprietário em 02/12/2026; issue #129) |
| UI-014 | P2 | parcial | [#160](https://github.com/guiazca/home-erp/pull/160) | Testes de componente, fundidos em `242ac6d`: `aria-describedby` e `aria-invalid` no início de sessão; falham na `main` antes da correção | revisão | Residual (textos da API em inglês e erros noutros formulários) na issue #153; browser por testar |
| UI-016 | P2 | não implementada | não | não | adiado | Contraste dos arquivados (adiado por decisão do proprietário em 02/12/2026; issue #129) |
| UI-022 | P3 | não implementada | não | não | desenvolvimento | Formulários perdem-se sem aviso; bloqueado na PR #78 |
| UI-024 | P2 | não implementada | não | não | adiado | Estados do calendário só diferem na cor do contorno (adiado por decisão do proprietário em 02/12/2026; issue #129) |
| PRF-003 | P2 | parcial | na PR #321, não integrada | Testes de integração de concorrência, rollback e recálculo na PR | revisão | Limitação aceite: seis compras de 120 prestações passam; timeout não alterado; falta merge pelo proprietário e reauditoria |
| PRF-004 | P2 | não implementada | não | não | desenvolvimento | Importação grande passa os 60 s do proxy sem mensagem |

### Necessidades

| Necessidade | Quantidade | Defeitos |
| --- | --- | --- |
| desenvolvimento | 6 | IMP-021, TRC-021, UI-004, UI-009, UI-022, PRF-004 |
| decisão | 2 | TRC-008, DOM-008 |
| revisão | 4 | IMP-020, UI-010, UI-014, PRF-003 |
| validação | 0 |  |
| adiado | 6 | CON-016, UI-011, UI-012, UI-013, UI-016, UI-024 |

## Verificação e CI (15)

| ID | G | C | Defeito | Prova |
| --- | --- | --- | --- | --- |
| TST-001 | P2 | C2 | Teste que falha entre os dias 6 e 25 (CI vermelho a partir de 06/12/2026). **Integrado** na `main` a 27/11 ([#35](https://github.com/guiazca/home-erp/pull/35)) | C |
| TST-002 | P2 | C2 | Nenhum teste falha se o livro aceitar desequilíbrio. **Integrado** na `main` a 29/11 ([#61](https://github.com/guiazca/home-erp/pull/61), `d9d2885`) | U |
| TST-003 | P2 | C2 | A guarda de sessão só de leitura nunca é executada por testes. **Integrado** na `main` a 28/11 ([#49](https://github.com/guiazca/home-erp/pull/49)) | U |
| TST-004 | P2 | C2 | Filtro de household no livro sem teste. **Integrado** na `main` a 29/11 ([#61](https://github.com/guiazca/home-erp/pull/61), `d9d2885`) | U |
| TST-005 | P2 | C2 | Saldos podem contar cancelados sem alarme. **Integrado** na `main` a 29/11 ([#61](https://github.com/guiazca/home-erp/pull/61), `d9d2885`) | U |
| TST-006 | P3 | C1 | Fronteiras sem teste. **Parte integrada** a 29/11 ([#61](https://github.com/guiazca/home-erp/pull/61): arredondamento, M03); faltam M21, M24 e M43 | U |
| TST-007 | P3 | C1 | Um teste depende da ordem | U |
| TST-008 | P3 | C1 | A guarda de diálogos nativos não vê `confirm()`. **Integrado** na `main` a 02/12 ([#127](https://github.com/guiazca/home-erp/pull/127), `b1e7990`) | U |
| TST-009 | P2 | C2 | O CI pode ficar verde sem validar o código anterior | S |
| TST-010 | P3 | C1 | O âmbito do CI salta tudo quando o diff falha | U |
| TST-011 | P2 | C2 | A release publica sem integração nem consulta ao CI | S |
| TST-012 | P2 | C2 | O secret scan falha formas comuns de segredo | U |
| TST-013 | P2 | C3 | Restauro, imagens, smokes e browser fora do CI | U |
| TST-014 | P3 | C1 | `|| true` no Dockerfile abrange a build | S |
| TST-015 | P3 | C1 | Documentação promete verificações de CI que não existem | S |

## Não contados

| ID | Razão |
| --- | --- |
| XSEC-005 | limitação conhecida: duas instâncias avaliam o dobro das tentativas |
| XSEC-007 | defeito da própria correção da SEC-001 (P3), não do código auditado; corrigido e integrado com ela |
| XCR-001 | erro da própria auditoria no documento da contenção (P3); corrigido e integrado com a SEC-001 |
| FIN-014 | decisão de negócio pendente (casas abaixo da unidade mínima) |
| FIN-015 | limitação C8 observada |
| DOM-016 | decisão de negócio pendente (vencimento no dia do fecho) |
| DOM-017 | limitação (fuso do agregado não configurável) |
| PRF-008 | decisão pendente (limiares de desempenho) |

Também não se conta a contradição entre o invariante **I13** e o arranque da API: o dano observável é a BKP-010. O **P0 de login em produção** anterior à auditoria (0.2.0 e 0.3.0) continua aberto e não é um achado novo.

## Causas comuns

Agrupam defeitos **distintos** que pedem a mesma correção ou o mesmo teste. Não reduzem a contagem. São uma leitura da coordenação, **não provada** por correções.

| Causa | Defeitos | Direção |
| --- | --- | --- |
| Validar fora da transação e escrever sem condição | CON-001, 002, 003, 004, 006, 007, 009, 010, 012, 014, 015; IMP-009 | Bloquear ou condicionar a escrita dentro da transação; um teste por cada par «operação contra o que a invalida» |
| Sem idempotência nas rotas que criam dinheiro ou obrigações | CON-008, CON-018, UI-003 | Chave de idempotência por formulário e mensagem de resultado incerto |
| O ecrã só mostra erros do tipo previsto; outros desaparecem | CON-018, PRF-004, UI-003, UI-004 | Tratar falhas de rede e respostas que não são JSON num só sítio |
| Backup sem snapshot comum nem verificação dos originais | BKP-001, 002, 003, 006 | Contar no mesmo snapshot; conferir somas; nunca apagar o último comprovadamente restaurável |
| Base `homeerp` ausente tratada como normal | BKP-007, 010, 011 | **Duas** correções: o restauro não pode deixar a base ausente, e o arranque não pode criar uma vazia e aberta |
| Regra de duplicados diferente entre pré-visualização e confirmação | IMP-001, 002, 008, 011, 012; TRC-004 | Uma só regra, independente da ordem, com motivo por linha |
| Leitor de ficheiros permissivo | IMP-003, 005, 006, 007, 019; TRC-003 | Recusar o que não se entende; cada linha do ficheiro com destino e motivo |
| Cobranças geradas e apagadas sem olhar ao período | DOM-001, 002, 003, 005; CON-009 | Identificar a cobrança pelo período e nunca apagar o que já venceu |
| Validação de datas e de entradas | FIN-006, FIN-007, FIN-008, DOM-011, SEC-002, IMP-016 | Um validador estrito partilhado: datas civis, casas por moeda, 400 em vez de 500 |
| Listas truncadas sem aviso | PRF-001, FIN-004, UI-008, IMP-020, PRF-007 | Paginar de verdade, ou dizer que a lista está cortada |
| Números monetários fora das regras no ecrã | UI-002, UI-028, FIN-011 | Uma só leitura e apresentação de montantes (ADR-0013) |
