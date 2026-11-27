# ENG-001 — Decisões pendentes, por prioridade

**Atualizado:** 27/11/2026. Os números **D** são os da
[QA-001](../qa/decisoes-pendentes.md), onde está o contexto completo. Os **DE** são
novos, do [plano de remediação](../../plans/15-plano-de-remediacao-1.0.0.md).
**Nenhuma recomendação é uma autorização.** Para o estado atual das D, vale esta
página.

## Estado das decisões já tratadas

| D | Estado |
| --- | --- |
| D1 (TST-001) | Executada até à aprovação: [#35](https://github.com/guiazca/home-erp/pull/35). **Falta o merge** |
| D3 (push das branches) | Feita na QA-001 |
| D5 (SEC-001) | PR [#36](https://github.com/guiazca/home-erp/pull/36). **Falta o merge.** ADR-0025 continua **Proposto** |
| D16 (reserva) | [Proposta](reserva-de-areas-proposta.md), **não aplicada** |
| D17 (merge automático) | Aplicada ao *prompt* da rotina; texto do `AGENTS.md` e do registo diário no PR da ENG-001 |
| D18 (conectores) | **Feita no que pediste:** os quatro retirados (por confirmar na 1.ª execução). Sobram outros privilégios: P0-3 |
| D19 (catálogo) | PR [#37](https://github.com/guiazca/home-erp/pull/37). **Falta o merge** |

## P0 — Já

| N.º | Decisão | Porquê agora | Recomendação |
| --- | --- | --- | --- |
| P0-1 | **Integrar o [#35](https://github.com/guiazca/home-erp/pull/35)** | A partir de **06/12** a integração falha nos dias 6 a 25 | Aprovar |
| P0-2 | **D2 — proteger a produção** (ação tua) | Há P0 abertos nas versões publicadas | Limitar a redes de confiança e aplicar a contenção da SEC-001 pelo documento 24 **na versão atual do #36** (o procedimento foi corrigido depois da revisão) |
| P0-3 | Retirar da rotina o conector Claude Code Remote e as ferramentas `WebSearch` e `WebFetch` | Privilégios que a missão não precisa; o *prompt* não os bloqueia | Retirar ([como](../../operations/04-rotina-diaria.md#como-fechar-manual-pelo-proprietário)) |
| P0-4 | Proteger a `main` de facto | Hoje nada impede um push direto | GitHub Pro com *ruleset* (PR e `Verify` obrigatórios); em alternativa, aceitar por escrito |

## P1 — Esta semana

| N.º | Decisão | Alternativas e recomendação |
| --- | --- | --- |
| P1-1 | Integrar o [#36](https://github.com/guiazca/home-erp/pull/36), depois do #35 | Aprovar. Não protege a produção |
| P1-2 | Integrar o [#37](https://github.com/guiazca/home-erp/pull/37), depois do #36 | Aprovar. Depois do #36 há um conflito em `01-current-state.md`, a resolver na branch do #37 antes de aprovar |
| P1-3 | Integrar o [#38](https://github.com/guiazca/home-erp/pull/38) (ENG-001) | Aprovar o conteúdo ou pedir alterações. Integrar **não** aprova o Standard nem o plano. Tem um efeito imediato: a rotina passa a escolher **só** da lista de elegíveis do plano |
| P1-4 | Aprovar o [Engineering Standard](../../engineering/01-engineering-standard.md) | Aprovar, alterar ou rejeitar. Ao aprovar, muda o seu estado e a frase no `AGENTS.md` |
| P1-5 | D16 — aplicar a reserva por lista de permissão | Opção C, depois do #37, da ENG-001 e de ler a primeira execução |
| P1-6 | Limite de trabalho em curso | 2 PR de produto e 3 da rotina |

## P2 — Antes da onda 1 (recuperação)

| N.º | Decisão | Recomendação |
| --- | --- | --- |
| **D4** | Autorizar a fase de correções e **que ondas** | Autorizar **só as ondas 0 e 1**, mais o R2.1 (testes) |
| **D6** | Invariante I13 contra o arranque que cria a base (BKP-010) | ADR que o substitua, com o arranque a **recusar** criar a base numa instalação já iniciada |
| **D7** | BKP-005: revisão humana | Fazê-la antes de dar a correção por boa |
| DE-1 | Quando é que um backup é «com êxito»? (a) mesmo snapshot e originais conferidos, com «ensaiado» como estado à parte; (b) só depois do ensaio | (a), e a retenção protege o último **ensaiado**. (b) custa tempo e disco em cada backup |
| DE-2 | Restaurar com originais em falta (BKP-003) | Permitir a base com aceitação explícita e lista dos ficheiros em falta |
| DE-3 | Como distinguir primeira instalação de base perdida (com a D6) | Marca persistida fora da base, definida na instalação; em dúvida, o arranque falha |
| DE-4 | O que sobe para o CI (custa minutos) | A release exige o CI com integração verde **no mesmo commit**; backup e browser continuam locais e obrigatórios pelo Standard |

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
| DE-14 | **Ponto de controlo da data**, proposto para **15/12**: o que cabe em 31/12? | Se a onda 1 e os P1 não estiverem fechados, mover a data por escrito. **Não baixar critérios** |
| DE-15 | Afrouxar a proteção de `home-erp-postgres` (regra fixada na QA-001) | Manter: as correções usam bases descartáveis |
