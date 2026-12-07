# ENG-001 — Decisões pendentes, por prioridade

**Atualizado:** 27/11/2026. Os números **D** são os da
[QA-001](../qa/decisoes-pendentes.md), onde está o contexto completo. Os **DE** são
novos, do [plano de remediação](../../plans/15-plano-de-remediacao-1.0.0.md).
**Nenhuma recomendação é uma autorização.** Para o estado atual das D, vale esta
página.

## Decidido a 27/11/2026 (segunda ordem do proprietário)

| Decisão | Estado |
| --- | --- |
| D1, D5, D19 — [#35](https://github.com/guiazca/home-erp/pull/35), [#36](https://github.com/guiazca/home-erp/pull/36), [#37](https://github.com/guiazca/home-erp/pull/37) | Integração autorizada. **O ADR-0025 continua Proposto** e a branch da persistência não se integra |
| #38 (ENG-001) | Integração autorizada **se** a revisão independente não tiver objeções relevantes |
| D3 | Feita na QA-001 |
| D4 | **Início da REM-001, primeira onda:** R1.2 a R1.5 e R1.9. R2.1 por confirmar; o resto por autorizar. Novos PR de remediação **sem** integração automática |
| D16 | Aprovada e aplicada como **lista de permissão** (opção C da [proposta ENG-001](reserva-de-areas-proposta.md), não a opção c da QA-001) |
| D17 | Aplicada: *prompt* da rotina, `AGENTS.md` e registo diário |
| D18 | Feita: a rotina ficou **sem conectores** e sem `WebSearch` nem `WebFetch` (por confirmar na primeira execução) |
| Engineering Standard | Aprovado, sob condição da revisão e validação do #38 |
| Limite de trabalho em curso da rotina | 3 correções por rever e 1 defeito por execução |
| DE-14 | Aceite: **avaliação intermédia a 15/12** sobre a data de 31/12 |

## Decidido a 27/11/2026 (integração da primeira onda)

| Decisão | Estado |
| --- | --- |
| [#41](https://github.com/guiazca/home-erp/pull/41), [#43](https://github.com/guiazca/home-erp/pull/43), [#42](https://github.com/guiazca/home-erp/pull/42) | Integração autorizada e feita, por esta ordem |
| Decisões técnicas da retenção (#43): protege o atual e o mais recente que passou um ensaio | **Aprovadas.** A DE-1 (quando um backup é «com êxito») não foi decidida |
| **DE-4** | **Aprovada** na forma recomendada na altura: a própria release corre integração, migrations e *drift*. Substitui a recomendação antiga desta página («exigir o CI verde no mesmo *commit*») |
| **BKP-018** | **P1** |
| Nota de cobertura na constituição (#42) | Movida para a [cobertura dos testes](../../engineering/02-cobertura-dos-testes.md); o documento dos invariantes não mudou |
| **D7** | Continua pendente (a 27/11; fechada a 28/11, [registo](../rem-001/d7-bkp005.md)) |

## Decidido a 27/11/2026 (R1.3 e R1.4)

**D6 — decidida pelo proprietário.** Texto da decisão:

- Uma instalação genuinamente nova pode inicializar uma base vazia.
- Uma instalação anteriormente inicializada que perdeu a base de dados deve falhar
  de forma segura.
- Não abrir automaticamente o registo de utilizadores.
- Não substituir dados nem iniciar uma recuperação destrutiva automaticamente.
- Apresentar instruções claras de recuperação.

Implementa-se no **R1.4**. Continua por decidir **como** distinguir os dois casos
(**DE-3**); a decisão não se pronuncia sobre o texto do invariante **I13**, e o
R1.4 tem de confirmar se a implementação o exige (por ADR). **A D7 continuava
pendente nesta data** ([fechada a 28/11](../rem-001/d7-bkp005.md)).

**Requisito do proprietário (BKP-003, R1.3):** o backup de segurança de um estado
danificado **não é apresentado como um backup normalmente restaurável**.

## P0 — Já

| N.º | Decisão | Porquê | Recomendação |
| --- | --- | --- | --- |
| P0-2 | **D2 — proteger a produção** (ação tua) | Há P0 abertos nas versões publicadas | Limitar a redes de confiança e aplicar a contenção da SEC-001 pelo [documento 24](../../operations/24-contencao-sec-001.md) |
| P0-4 | Proteger a `main` de facto | Hoje nada impede um push direto | GitHub Pro com *ruleset* (PR e `Verify` obrigatórios); em alternativa, aceitar por escrito |

## P2 — Necessárias durante a onda 1 (recuperação)

| N.º | Decisão | Recomendação |
| --- | --- | --- |
| DE-16 | O R2.1 (testes que protegem o livro, REM-002) pode arrancar já? | Sim: só testes, sem colisões, e é condição para mexer em dinheiro |
| **D7** | BKP-005: revisão humana. **Fechada a 28/11** sem ela ([registo](../rem-001/d7-bkp005.md)) | Continua recomendada antes da Release Candidate |
| DE-1 | Quando é que um backup é «com êxito»? (a) mesmo snapshot e originais conferidos, com «ensaiado» como estado à parte; (b) só depois do ensaio | (a), e a retenção protege o último **ensaiado**. (b) custa tempo e disco em cada backup |
| DE-2 | Restaurar com originais em falta (BKP-003) | Permitir a base com aceitação explícita e lista dos ficheiros em falta |
| DE-3 | Como distinguir primeira instalação de base perdida (a D6, já decidida, fixa o comportamento) | Marca persistida fora da base, definida na instalação; em dúvida, o arranque falha |

## P3 — Antes das ondas 2 e 3 (dinheiro e importação)

| N.º | Decisão | Recomendação |
| --- | --- | --- |
| **D8** | Casas abaixo da unidade mínima (UI-002, FIN-008) | Recusar em movimentos, faturas e recorrências; 6 em taxas e preços unitários; sem reescrever o guardado |
| **D9** | Registo manual depois da pré-visualização (TRC-013, XIMP-002) | Recusar a linha com «é outro movimento» explícito; o resultado diz o que ficou de fora |
| **D11** | UI-019: gravidade e remédio | Confirmação que diga o que se perde; mantém P1 |
| **D12** | Gravidades em divergência (FIN-004, UI-001, PRF-001) | Manter as propostas |
| **D14** | `amd64` real e extratos reais | Validação dos extratos por ti, localmente; **nenhum agente os recebe** |
| DE-5 | Ordem única de bloqueios (ADR curto) | Aprovar o ADR antes do R2.2 |
| DE-7 | Desenho da idempotência (ADR): (a) tabela genérica de chaves com resposta guardada; (b) chave no registo criado, como nos benefícios | Decidir no ADR. Inclinação para (b), por reutilizar o que existe, **se** cobrir todas as rotas e a repetição da resposta |
| DE-9 | Extrato em EUR numa conta BRL (IMP-015) | Recusar |
| DE-10 | Destino de cada linha importada (TRC-008): (a) guardado, com migration, e visível no histórico; (b) só na resposta da confirmação | (a): o teu critério obrigatório pede rastreabilidade de **cada** linha. **Confirmar que o consideras correção e não funcionalidade nova** |
| DE-11 | A web não liga a um movimento manual (IMP-010): (a) permitir ligar no ecrã (a API já o faz); (b) avisar e deixar por marcar | (b) para a 1.0.0, pelo congelamento. (a) é melhor para quem usa |

**DE-11 decidida a 1/12/2026 pelo proprietário: opção (b), com uma alteração.** Não se implementa a ligação a movimentos manuais nesta fase; quem importar uma linha sinalizada como «Talvez duplicado» de um movimento manual tem de confirmar explicitamente que é outro movimento, e essa decisão fica auditada. Reutiliza a declaração existente de movimento registado (D9, `notRecordedMovement`). A ligação a movimentos manuais fica para avaliação futura em issue separado.

**Alteração a 5/12/2026, pelo proprietário, só para a issue [#123](https://github.com/guiazca/home-erp/issues/123):** o proprietário autorizou a alternativa (a) antes da publicação experimental, substituindo o adiamento acima **apenas para esta funcionalidade**. A pré-visualização mostra o movimento manual candidato (data, descrição e valor) e a escolha é explícita: **ligar a esse movimento**, **é outro movimento** (declaração D9, auditada) ou **ignorar**. A ligação não cria movimento, não altera valor, categoria ou saldo do movimento existente, e nunca é aplicada sozinha: candidatos ambíguos (mais de um movimento igual à mesma distância) exigem escolha explícita. A API valida conta, moeda, montante, janela de 5 dias, household e não reutilização do movimento. Ligação via `linkToTransactionId`; testes em `apps/web/src/pages/import-link-manual.test.tsx` e `apps/api/test/integration/import-manual-link.itest.ts`.

**DE-6 e DE-13 decididas a 29/11/2026**, com as recomendações da tabela abaixo
([registo](../sprint-29-11/decisoes.md)).

## P4 — Antes das ondas 4 e 5

| N.º | Decisão | Recomendação |
| --- | --- | --- |
| **D10** | Cobrança vencida é um registo? (DOM-002 passa a P1 se sim). **Se disseres que sim, antecipar o R2.5** | Sim; nunca se apaga |
| DE-6 | Fornecedores que só diferem em maiúsculas (CON-007): (a) validar sob bloqueio; (b) índice único com migration e tratamento dos duplicados | (a) |
| DE-8 | Unicidade da cobrança por período: bloqueio ou migration | Bloqueio primeiro |
| DE-12 | Listas cortadas: paginação ou aviso | Paginar Transações; aviso explícito nas restantes |
| DE-13 | Variação de fatura sem linhas (DOM-008) | Não atribuir à tarifa; mostrar «sem decomposição» |
| **D15** | BKP-017, BKP-009, fuso, instrumentos e aceitação de P2/P3 | As da QA-001 |

## P5 — Antes da Release Candidate

| N.º | Decisão | Recomendação |
| --- | --- | --- |
| **D13** | Critérios C-01 a C-23 e os números de C-09 e C-16 | Aprovar os critérios já; os números depois de medir |
| D5 (resto) | ADR-0025 | Só depois da cadeia de restauro corrigida |
| DE-14 | **Avaliação de 15/12** (aceite): o que cabe em 31/12? | Se a onda 1 e os P1 não estiverem fechados, mover a data por escrito. **Não baixar critérios** |
| DE-15 | Afrouxar a proteção de `home-erp-postgres` (regra fixada na QA-001) | Manter: as correções usam bases descartáveis |

**Pendente de confirmação do proprietário (7/12/2026):** a alteração de 5/12/2026 que autoriza a alternativa (a) aparece só no PR #161, sem outro registo no repositório. Ver [revisão do PR #161](../pr-161/revisao.md), secção «Decisões do proprietário». Até confirmação, não se considera decidida.
