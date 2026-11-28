# QA-001 — Catálogo único de defeitos

Gerado por [`gen_catalogue.py`](evidence/coord/harness/gen_catalogue.py): as contagens são **calculadas**, e o gerador falha se um identificador da auditoria não estiver no catálogo, como outro nome ou na lista do que não se conta. O detalhe de cada defeito está em [`achados/`](achados/). Commit auditado: `71db752`.

## Contagem

| Conjunto | P0 | P1 | P2 | P3 | Total |
| --- | --- | --- | --- | --- | --- |
| **Defeitos de produto confirmados** | 6 | 22 | 58 | 40 | 126 |
|   integrados na `main`, **sem release** | 3 | 3 | 0 | 0 | 6 |
|   corrigidos em branch, por integrar | 2 | 0 | 0 | 0 | 2 |
|   **sem correção completa** | 1 | 19 | 58 | 40 | 118 |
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

Em **qualquer** dos cenários há P0 e P1 abertos.

«Em branch» **não** é corrigido, e «integrado» **não** é publicado nem instalado: sem uma release, **todos os defeitos continuam nas versões publicadas**.

## Estado da remediação

Só identificadores com trabalho. Os restantes estão **abertos**. Estados: aberto → em branch → integrado → reauditado → publicado.

| ID | Estado | PR | Prova | Falta |
| --- | --- | --- | --- | --- |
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
| BKP-006 | integrado | [#43](https://github.com/guiazca/home-erp/pull/43) | `test-backup-consistency.mjs`: com os *scripts* anteriores 44 passam e 3 falham (o backup novo é apagado); na branch 70/70; teste de paridade entre as duas implementações; suite 162/162; QA independente: na base o backup «com êxito» apagou-se a si próprio e a todos os reais; no candidato nada disso; integrada em `23f92e5` | Reauditoria, release |
| BKP-007 | em branch | [#46](https://github.com/guiazca/home-erp/pull/46) | `scripts/test-restore-recovery.mjs`: com o *script* da `main`, o corte entre as trocas seguido de repetição termina com êxito e apaga a única cópia com os dados recentes. A revisão e a QA reprovaram as duas primeiras versões do PR (`da6b839` e `1edeedf`; contra a `1edeedf`, o teste atual dá 121 passam, 14 falham); com as correções, 135/135 | Revisão e QA da versão final, aprovação e integração |
| BKP-010 | em branch | [#46](https://github.com/guiazca/home-erp/pull/46) (restauro, integrado) e [#47](https://github.com/guiazca/home-erp/pull/47) (arranque) | **Restauro** (#46): com o PostgreSQL sem responder em cada uma das quatro fases da troca, sai 3 e mantém o bloqueio. **Arranque:** `scripts/test-boot-guard.mjs`, 33/33 com a correção; contra a imagem da `main`, a API cria a base em falta, arranca sobre bases vazias e aceita o registo de um estranho | Integração do #47 |
| BKP-011 | aberto | [#46](https://github.com/guiazca/home-erp/pull/46) (parte) | Dois caminhos corrigidos: a base em falta ou vazia depois de um corte passa a parar com instruções; a base deixada fechada é reaberta, em vez de a recuperação levar a saltar o backup de segurança e repor a palavra-passe antiga (reproduzido pela QA na pilha completa) | Os outros caminhos da recuperação documentada; o corte a meio da movimentação dos ficheiros não tem teste automático |
| BKP-015 | aberto | — | Continua **suspeita**. QA do #43, **só por leitura**: um restauro pelo ecrã começado enquanto o `recover.sh` ensaia pode substituir o bloqueio de escritas da recuperação e, quando o seu backup de segurança esbarra no bloqueio de operações, **retirá-lo**, talvez durante a troca. O tratamento do bloqueio não muda no #43 | Ensaio por fazer (o da QA foi travado por uma verificação de segurança da ferramenta e não se repetiu); R1.4 |

<a id="achados-posteriores"></a>

## Achados posteriores à QA-001

Defeitos encontrados **durante** a remediação. **Não entram nas contagens** da auditoria.

| ID | Gravidade | Defeito | Estado | Prova | Falta |
| --- | --- | --- | --- | --- | --- |
| BKP-018 | P1 (decidida) | Depois de um restauro, a API podia ficar a responder 500 até ser reiniciada: uma consulta (a do `/health/ready`) a começar durante o `$disconnect()` deixava o motor do Prisma marcado como iniciado e nunca ligado, e voltar a desligar não o reparava | integrado | Causa lida no `LibraryEngine` do Prisma 6.19.3. Teste de integração que falha com o comportamento anterior e passa com a correção (a API deixa de desligar o motor e espera que o *pool* teste as ligações). [#45](https://github.com/guiazca/home-erp/pull/45): reprodução na *stack* real, 8/8 voltas com carga (antes, 500 permanente à 1.ª); suite 162/162 | Integrada em `c3edc32` (QA `PASS WITH NOTES`, CI da `main` verde). Reauditoria. Custo: cerca de 16 s a mais de manutenção depois de um restauro |
| BKP-019 | P2 (proposta) | O ensaio de restauro em modo do anfitrião deixa um volume anónimo com a base restaurada (dados pessoais) na máquina | integrado | [#41](https://github.com/guiazca/home-erp/pull/41), `8eb65b3`: `scripts/test-restore-cleanup.mjs` (27/27; 30/30 com a retenção), com sentinelas que sobrevivem; revisão final `APPROVE`; QA independente `PASS` (fuga reproduzida na base, ausente no candidato) | Reauditoria; volumes antigos removem-se pelo documento 09 |

## Como ler a coluna «Prova»

**C** repetido pela coordenação · **R** revisão cruzada independente · **D** encontrado em separado por dois auditores · **U** um só auditor, com reprodução (ou, em documentação, comparação direta) · **S** suspeita por leitura de código · **B** reprodução independente bloqueada. Auditores, revisores e coordenação são o mesmo modelo de IA: a independência é de contexto e de instrumentos.

## P0 (6)

| ID | Área | Defeito | Também registado como | Prova | Notas |
| --- | --- | --- | --- | --- | --- |
| SEC-001 | Segurança | Um pedido sem autenticação derruba a API e repõe o limite de login | — | C R | Integrado na `main`, sem release. Afeta a 0.3.0. Produção por conter |
| BKP-001 | Backup | Uma escrita durante o backup torna-o irrecuperável, com «sucesso» | — | C R | Integrado na `main`, sem release. 0.3.0 também |
| BKP-003 | Backup | Um original danificado leva a retenção a apagar todos os backups restauráveis | — | C R | Integrado na `main`, sem release. 0.3.0 também |
| BKP-005 | Segurança | A mitigação do login da 0.3.0 contorna-se | XSEC-002 | B | Duas execuções e uma orientada; **sem reprodução independente às cegas** |
| BKP-007 | Restauro | A recuperação de um restauro interrompido apaga o estado anterior | — | C R | Em branch, por integrar. Não ocorre na 0.3.0 |
| BKP-010 | Restauro | Rollback falso com o PostgreSQL em baixo; instância vazia e tomável | — | C R | Em branch, por integrar. 0.3.0 também |

## P1 (22)

| ID | Área | Defeito | Também registado como | Prova | Notas |
| --- | --- | --- | --- | --- | --- |
| BKP-002 | Backup | Ficheiros arquivados antes do dump: backup «com êxito» irrecuperável | — | R | Integrado na `main`, sem release. 0.3.0 também. Mesma causa que BKP-001 |
| BKP-004 | Backup | Um backup por cada hora perdida apaga os anteriores | — | R | Integrado na `main`, sem release. 0.3.0: código idêntico |
| BKP-006 | Backup | Pastas com data futura destroem a retenção, incluindo o backup novo | — | C R | Integrado na `main`, sem release. 0.3.0 também |
| BKP-008 | Restauro | Escritas confirmadas ficam fora do backup de segurança e da base restaurada | — | R | — |
| BKP-011 | Restauro | A recuperação documentada não converge e pode repor a palavra-passe antiga | — | C R | — |
| IMP-001 | Importação | Compra legítima repetida vem «Duplicado»; com o pedido da web pode criar a mais | TRC-006 | D R | Avaliações P1–P2. P1: o pedido que a própria web monta cria a mais |
| IMP-002 | Importação | Identificador repetido: 3 «Novo», 1 gravada, sem motivo | TRC-005 | D R | Avaliações P1–P2. P1: duas das três avaliações; movimento legítimo não gravado |
| IMP-003 | Importação | Aspas soltas fundem linhas; valor ou data vêm de outra linha | TRC-002 | D R | — |
| IMP-005 | Importação | Valor incompatível com o separador decimal é multiplicado por 10 ou 100 | — | C D R | Nos leitores BB e Bradesco o separador é fixo e não há aviso (confirmado no código compilado) |
| IMP-008 | Importação | A mesma linha de pagamento de cartão cria dois pagamentos | TRC-001 | D R | — |
| XIMP-001 | Importação | O mapeamento de um ficheiro passa para o seguinte (valores 100×, datas trocadas) | — | C | — |
| TRC-003 | Importação | Um CR isolado funde duas linhas: valor alterado e movimento perdido | — | R | Gatilho pouco provável |
| TRC-004 | Importação | A ordem em que se marcam as linhas faz perder uma compra legítima | — | R | — |
| FIN-002 | Relatórios | «Despesas por pessoa» fica errado e negativo com tarifa | — | R | — |
| FIN-004 | Faturas | O histórico devolve as 36 faturas mais antigas | DOM-006, UI-006 | D R | Avaliações P1–P2. **P1, contra a revisão cruzada:** o contorno que ela aponta é pela API (faturas com contrato) ou o calendário, que não serve para comparar. 2 avaliações P1, 2 P2 |
| CON-001 | Concorrência | Decisão sobre dinheiro devolvido fica ativa sem dinheiro devolvido | — | C | **Bloqueador da RC** |
| CON-015 | Concorrência | A mesma despesa liquida duas cobranças, sem saída pela API | — | C | **Bloqueador da RC** |
| CON-008 | Concorrência | Sem idempotência, uma resposta perdida duplica o movimento | — | C | **Bloqueador da RC** |
| UI-001 | Interface | A web não permite terminar sessão | — | R | Avaliações P1–P2. **P1, contra a revisão cruzada:** o contorno dela (apagar os dados do site) não revoga a sessão no servidor |
| UI-002 | Interface | «1.234» é guardado como 1,234 em faturas, recorrências, repartição e regularização | — | R | — |
| UI-003 | Interface | Falha de rede sem mensagem; repetir duplica | — | R | — |
| UI-019 | Interface | Emparelhar é um clique sem confirmação e anular não repõe os originais | — | R | Avaliações P0–P2. **P1, contra a revisão cruzada (P2):** ela refez o estado nos ecrãs, mas com registos **novos** e dados que deixam de estar visíveis. **P0** se «recuperação» exigir repor os originais |

## P2 (58 confirmados e 1 suspeita(s))

| ID | Área | Defeito | Também registado como | Prova | Notas |
| --- | --- | --- | --- | --- | --- |
| SEC-002 | Segurança | Byte NUL em texto livre dá 500; em desenvolvimento expõe caminhos | — | R | — |
| SEC-003 | Operação | A imagem da API leva dependências de desenvolvimento | — | R | — |
| SEC-004 | Operação | Só o backup-agent tem limites de recursos (contra o invariante I12) | — | R | — |
| BKP-012 | Restauro | Rollback para a 0.3.0 repõe acessos antigos; documentação incompleta | — | U | O auditor chamou-lhe limitação conhecida; conta-se pela documentação incompleta, que é o defeito |
| BKP-014 | Operação | Sem `HOME_ERP_VERSION`, o compose resolve para a 0.2.0 | — | U | — |
| BKP-015 | Restauro | `recover.sh` em paralelo com a interface pode retirar o bloqueio do outro | — | S | — |
| BKP-017 | Restauro | O reconhecimento «backup de versão mais recente» desliga-se em silêncio | XCR-002 | C R | Avaliações P2–P3. P2: revisão cruzada |
| IMP-004 | Importação | Leitores BB e Bradesco descartam linhas sem registo | TRC-011 | D R | Avaliações P1–P2. P2 até um extrato real mostrar as formas que perdem movimentos |
| IMP-006 | Importação | Células ambíguas aceites com outro valor | TRC-016 | D R | Avaliações P1–P2. P2: revisão cruzada da importação |
| IMP-007 | Importação | Sufixo D/C lido com o sinal errado (formato não demonstrado) | — | R | Avaliações P1–P2. P2: formato não demonstrado |
| IMP-009 | Importação | Linha do banco e linha do cartão confirmadas juntas tiram o dinheiro duas vezes | — | R | — |
| IMP-010 | Importação | A web não liga a um movimento manual; marcar duplica | — | R | — |
| IMP-011 | Importação | Linhas escolhidas ignoradas sem motivo, com o lote fechado | TRC-007 | D R | Avaliações P1–P3. P2: revisão cruzada; a perda alcançável pela web já conta em TRC-004 e IMP-002 |
| IMP-012 | Importação | Pré-visualização e confirmação comparam de forma diferente | TRC-012 | D R | Avaliações P2–P3. P2: a igualdade entre pré-visualização e confirmação é obrigatória |
| IMP-014 | Importação | Confirmação interrompida: movimentos gravados que o lote e a auditoria não contam | TRC-015 | D R | Avaliações P2–P3. P2: o lote e a auditoria ficam errados |
| IMP-015 | Importação | Extrato em EUR numa conta BRL só avisa e grava 1:1 | — | R | — |
| IMP-018 | Importação | Reler a pré-visualização perde os erros e a linha com erro é confirmável | TRC-009 | D R | Avaliações P2–P3. P2: linha com erro confirmável |
| IMP-021 | Importação | Importação de benefícios corrompe acentos, incluindo o original guardado | — | R | Avaliações P2–P3. P2: corrompe o original guardado |
| IMP-022 | Importação | Coluna opcional vazia dá 400 e bloqueia os ficheiros seguintes | — | R | Avaliações P2–P3. P2: bloqueia os ficheiros seguintes |
| XIMP-002 | Importação | Linhas legítimas ficam por marcar e o resultado diz «Ignoradas: 0» | — | U | — |
| TRC-008 | Importação | Não se descobre o destino de cada linha | — | U | — |
| TRC-010 | Importação | Números de linha diferentes dos do ficheiro | — | U | — |
| TRC-013 | Importação | Registo manual depois da pré-visualização duplica sem aviso | — | U | Regra de negócio pendente |
| TRC-014 | Importação | O mesmo pagamento é proposto a duas linhas | — | U | — |
| TRC-018 | Importação | Ficheiro com `;` e muitas vírgulas é recusado | — | U | — |
| TRC-019 | Importação | Ligação aceita qualquer data e uma linha BRL ligada a um movimento EUR (API) | — | U | — |
| FIN-001 | Relatórios | A lista mostra a tarifa como valor da transferência | — | R | — |
| FIN-003 | Exportação | CSV simples perde o destino, valor e moeda entre contas com o mesmo nome | — | R | — |
| FIN-005 | API | Paginação por cursor omite e repete linhas quando há empates | — | R | — |
| FIN-006 | Datas | Datas impossíveis ou com hora mudam de dia, mês ou fatura de cartão | DOM-009, DOM-010 | D R | — |
| DOM-001 | Recorrências | Cobrança paga ou descartada reaparece ao mudar o dia | — | R | — |
| DOM-002 | Recorrências | Pausar apaga cobranças vencidas por pagar | — | R | Avaliações P1–P2. P2; P1 se o proprietário tratar as cobranças vencidas como registos |
| DOM-003 | Recorrências | Mudar para um dia já passado faz desaparecer o período corrente | — | R | — |
| DOM-004 | Orçamento | Fatura paga continua comprometida e gera «não chegou» | — | R | — |
| DOM-005 | Recorrências | Buraco de períodos após uma paragem longa | — | R | — |
| DOM-007 | Faturas | A variação compara contratos diferentes | — | R | — |
| DOM-008 | Faturas | Uma linha pontual, ou a falta de linhas, é atribuída à tarifa | — | R | — |
| CON-002 | Concorrência | Criações em paralelo geram recorrências duplicadas | — | R | — |
| CON-004 | Concorrência | As verificações repõem como em falta uma cobrança paga ou descartada | — | R | — |
| CON-009 | Concorrência | Gerar cobranças durante uma edição deixa duas no mesmo mês | — | R | Reproduz-se pela rota da web (dois PATCH) |
| CON-018 | Interface | 504 em HTML: sem mensagem; novo envio duplica | — | C | — |
| UI-004 | Interface | Erro da API apresentado como «não há dados» | — | R | — |
| UI-005 | Interface | Sessão revogada não leva ao login; dados em cache visíveis | — | R | — |
| UI-008 | Interface | O seletor de débito só oferece as 200 despesas mais recentes | — | U | — |
| UI-009 | Interface | Quem só lê vê ações de escrita | — | U | — |
| UI-010 | Interface | Valores fora de vista em larguras estreitas | — | U | — |
| UI-011 | Acessibilidade | Todos os ecrãs têm o mesmo título | — | U | — |
| UI-012 | Acessibilidade | Contorno dos campos abaixo do contraste exigido | — | U | — |
| UI-013 | Acessibilidade | O foco do teclado perde-se | — | U | — |
| UI-014 | Acessibilidade | Erros genéricos ou em inglês, sem associação ao campo | — | U | — |
| UI-015 | Interface | Moeda preferida ignorada | — | U | — |
| UI-016 | Acessibilidade | Arquivados abaixo do contraste exigido | — | U | — |
| UI-018 | Interface | Um formulário desatualizado repõe notas antigas | — | U | — |
| UI-024 | Acessibilidade | Estados do calendário só diferem na cor do contorno | — | U | — |
| UI-027 | Interface | Conta ou cartão alimentação sem movimentos não grava edições | — | R | — |
| PRF-001 | Interface | Transações mostra só 100 linhas, sem paginação; prestações futuras escondem o que já se gastou | FIN-010, UI-007 | D R | Avaliações P1–P2. P2: a revisão cruzada confirmou a pesquisa e o CSV como contorno (1 avaliação P1, 3 P2). P1 se rever o mês neste ecrã for função essencial |
| PRF-002 | Desempenho | Relatório de benefícios dá sempre 500 acima de ~33 mil movimentos | — | U | — |
| PRF-003 | Desempenho | Transações de 5 s expiram com um 500 genérico | CON-011, IMP-013 | D | — |
| PRF-004 | Desempenho | Importação grande passa os 60 s do proxy e o ecrã não diz nada | — | R | — |

## P3 (40 confirmados e 1 suspeita(s))

| ID | Área | Defeito | Também registado como | Prova | Notas |
| --- | --- | --- | --- | --- | --- |
| BKP-009 | Restauro | Troca de administrador entre backup e restauro (exige SQL) | — | U | — |
| BKP-013 | Backup | Bases e pastas órfãs com cópias de dados nunca são apagadas | — | U | — |
| BKP-016 | Documentação | O documento 09 contradiz o comportamento | — | U | — |
| IMP-016 | Importação | Um valor inaceitável dá 500 ao ficheiro inteiro | TRC-017 | D R | — |
| IMP-017 | Importação | A linha «original» BB/Bradesco é reconstruída e perde colunas | — | R | — |
| IMP-019 | Importação | Datas malformadas aceites | — | R | — |
| IMP-020 | Importação | O emparelhamento só vê os 2000 movimentos mais recentes | — | R | — |
| XIMP-003 | Importação | BB: valor «D» invertido duas vezes na conferência de saldos | — | U | — |
| TRC-020 | Importação | Contador desatualizado; coluna inexistente aceite | — | U | — |
| TRC-021 | Importação | Pagamento novo grava outra descrição | — | U | — |
| TRC-022 | Importação | Depois de «Recomeçar» envia a coluna de identificador anterior | — | U | — |
| FIN-007 | API | Entrada inválida dá 500 | — | U | — |
| FIN-008 | Cartões | Parcelamento altera o total em silêncio com casas a mais | — | R | Avaliações P2–P3. P3: revisão cruzada; diferença até meia unidade mínima, só com casas a mais |
| FIN-009 | API | Aceita entradas contraditórias | — | U | — |
| FIN-011 | Interface | As barras do histórico comparam moedas numa só escala | — | S | — |
| FIN-013 | Documentação | Documentação financeira errada | — | U | — |
| DOM-011 | Cartões | Valores minúsculos: 500, soma diferente, valor impagável | — | U | — |
| DOM-012 | Benefícios | Carregamento por transferência noutra moeda aceite (contra a ADR-0017) | — | U | — |
| DOM-013 | Benefícios | Recorrência de benefício soma no «a pagar» do banco | — | U | — |
| DOM-014 | Cartões | O estado da fatura de cartão não segue o tempo | — | U | — |
| DOM-015 | Faturas | Alertas antigos ficam abertos após preço retroativo | — | U | — |
| CON-003 | Concorrência | Alertas de cobrança em falta duplicados | — | U | — |
| CON-005 | Concorrência | Duas despesas diferentes com comerciante novo: uma recusada | — | R | Avaliações P2–P3. P3: revisão cruzada; erro visível e repetir resulta |
| CON-006 | Concorrência | `PATCH` parciais concorrentes gravam um contrato inválido | — | R | Avaliações P2–P3. P3: revisão cruzada; só pela API e recuperável |
| CON-007 | Concorrência | Fornecedores que só diferem em maiúsculas, em paralelo | — | U | — |
| CON-010 | Concorrência | Duas ligações de recuperação válidas ao mesmo tempo | — | U | — |
| CON-012 | Auditoria | Cadeia de auditoria quebrada em alterações concorrentes | — | U | — |
| CON-013 | Auditoria | Escritas sem evento de auditoria ou sem autor | — | U | — |
| CON-014 | Concorrência | Saldo inicial alterado depois de já haver movimentos | — | U | — |
| CON-016 | Operação | Ficheiros órfãos com dados de extratos | — | U | — |
| CON-017 | Operação | «Pronto» antes de o TCP aceitar ligações | — | U | — |
| UI-017 | Interface | O ano do relatório anual não se consegue escrever | — | U | — |
| UI-020 | Localização | Datas e decimais fora do formato português | — | U | — |
| UI-021 | Interface | Estados enganadores | — | U | — |
| UI-022 | Interface | Formulários perdem-se sem aviso | — | U | — |
| UI-023 | Interface | Convite ignorado em silêncio | — | U | — |
| UI-025 | Interface | Importação: usabilidade e foco | — | U | — |
| UI-026 | Localização | Coluna «Data (UTC)» com hora local (respostas simuladas) | — | U | — |
| UI-028 | Interface | Montantes enormes aparecem com um cêntimo a menos | FIN-012 | D | — |
| PRF-006 | Operação | Pedido abandonado não deixa registo de conclusão | — | U | — |
| PRF-007 | Desempenho | A paginação por cursor não limita as linhas na base | — | U | — |

## Verificação e CI (15)

| ID | G | Defeito | Prova |
| --- | --- | --- | --- |
| TST-001 | P2 | Teste que falha entre os dias 6 e 25 (CI vermelho a partir de 06/12/2026). **Integrado** na `main` a 27/11 ([#35](https://github.com/guiazca/home-erp/pull/35)) | C |
| TST-002 | P2 | Nenhum teste falha se o livro aceitar desequilíbrio | U |
| TST-003 | P2 | A guarda de sessão só de leitura nunca é executada por testes | U |
| TST-004 | P2 | Filtro de household no livro sem teste | U |
| TST-005 | P2 | Saldos podem contar cancelados sem alarme | U |
| TST-006 | P3 | Fronteiras sem teste | U |
| TST-007 | P3 | Um teste depende da ordem | U |
| TST-008 | P3 | A guarda de diálogos nativos não vê `confirm()` | U |
| TST-009 | P2 | O CI pode ficar verde sem validar o código anterior | S |
| TST-010 | P3 | O âmbito do CI salta tudo quando o diff falha | U |
| TST-011 | P2 | A release publica sem integração nem consulta ao CI | S |
| TST-012 | P2 | O secret scan falha formas comuns de segredo | U |
| TST-013 | P2 | Restauro, imagens, smokes e browser fora do CI | U |
| TST-014 | P3 | `|| true` no Dockerfile abrange a build | S |
| TST-015 | P3 | Documentação promete verificações de CI que não existem | S |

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
